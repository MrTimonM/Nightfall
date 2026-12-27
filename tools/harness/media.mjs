// Font metrics and PNG decoding, so layout can be measured without a watch or native modules.
import fs from 'node:fs'
import zlib from 'node:zlib'

export const FONT_PATH = ['C:/Windows/Fonts/NotoSans-Regular.ttf', 'C:/Windows/Fonts/segoeui.ttf', 'C:/Windows/Fonts/arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((p) => fs.existsSync(p))

let font
function loadFont() {
  if (font) return font
  const b = fs.readFileSync(FONT_PATH)
  const t = {}
  for (let i = 0, n = b.readUInt16BE(4); i < n; i++) {
    const o = 12 + i * 16
    t[b.toString('latin1', o, o + 4)] = b.readUInt32BE(o + 8)
  }
  const upm = b.readUInt16BE(t.head + 18)
  const nH = b.readUInt16BE(t.hhea + 34)
  const cmap = new Map()
  let best = 0
  for (let i = 0, n = b.readUInt16BE(t.cmap + 2); i < n; i++) {
    const sub = t.cmap + b.readUInt32BE(t.cmap + 4 + i * 8 + 4)
    const f = b.readUInt16BE(sub)
    if (f === 12 || (f === 4 && !best)) best = sub
  }
  if (b.readUInt16BE(best) === 12) {
    for (let i = 0, n = b.readUInt32BE(best + 12); i < n; i++) {
      const o = best + 16 + i * 12
      const s = b.readUInt32BE(o), e = b.readUInt32BE(o + 4), g = b.readUInt32BE(o + 8)
      for (let c = s; c <= e; c++) cmap.set(c, g + c - s)
    }
  } else {
    const sc = b.readUInt16BE(best + 6) / 2
    const end = best + 14, st = end + sc * 2 + 2, de = st + sc * 2, ro = de + sc * 2
    for (let i = 0; i < sc; i++) {
      const e = b.readUInt16BE(end + i * 2), s = b.readUInt16BE(st + i * 2), d = b.readUInt16BE(de + i * 2), r = b.readUInt16BE(ro + i * 2)
      for (let c = s; c <= e && c !== 0xffff; c++) {
        let g = r ? b.readUInt16BE(ro + i * 2 + r + (c - s) * 2) : c
        if (g || !r) g = (g + d) & 0xffff
        if (g) cmap.set(c, g)
      }
    }
  }
  const cache = new Map()
  font = {
    has: (c) => cmap.has(c),
    adv(c) {
      let v = cache.get(c)
      if (v === undefined) {
        const g = Math.min(cmap.get(c) ?? 0, nH - 1)
        cache.set(c, (v = b.readUInt16BE(t.hmtx + g * 4) / upm))
      }
      return v
    },
    asc: b.readInt16BE(t.hhea + 4) / upm,
    desc: -b.readInt16BE(t.hhea + 6) / upm,
  }
  return font
}

export function textWidth(s, size) {
  const f = loadFont()
  let w = 0
  for (const ch of String(s)) w += f.adv(ch.codePointAt(0))
  return w * size
}
export function missingGlyphs(s) {
  const f = loadFont()
  return [...String(s)].filter((c) => c !== '\n' && !f.has(c.codePointAt(0)))
}
export const LINE = 1.36
/** Ink box relative to the top of a 1.36em line: cap top and descender. */
export const INK_TOP = 0.34
export const INK_BOTTOM = 1.32

/** mode: 'wrap' | 'char' | 'ellipsis' | 'none'. Returns {lines:[{text,width}], truncated}. */
export function layoutText(text, size, w, mode, maxRows = Infinity) {
  const paras = String(text).split('\n')
  const lines = []
  let truncated = false
  const push = (s) => lines.push({ text: s, width: textWidth(s, size) })
  for (const p of paras) {
    if (mode === 'none' || !(w > 0) || textWidth(p, size) <= w + 0.5) {
      push(p)
      continue
    }
    if (mode === 'ellipsis') {
      let s = p
      while (s && textWidth(s + '...', size) > w) s = [...s].slice(0, -1).join('')
      push(s + '...')
      truncated = true
      continue
    }
    let cur = ''
    const parts = mode === 'char' ? [...p] : p.split(/(?<= )/)
    for (const part of parts) {
      if (textWidth((cur + part).trimEnd(), size) <= w + 0.5) cur += part
      else {
        if (cur) push(cur.trimEnd())
        cur = part
        while (textWidth(cur.trimEnd(), size) > w + 0.5 && [...cur].length > 1) {
          const c = [...cur]
          let k = c.length - 1
          while (k > 1 && textWidth(c.slice(0, k).join(''), size) > w) k--
          push(c.slice(0, k).join(''))
          cur = c.slice(k).join('')
        }
      }
    }
    if (cur) push(cur.trimEnd())
  }
  if (lines.length > maxRows) {
    lines.length = maxRows
    truncated = true
  }
  return { lines, truncated }
}

const pngCache = new Map()
/** {w,h, impure} ; impure = visible pixels with green or blue. null when the file is missing. */
export function pngInfo(file, wantPixels = false) {
  let e = pngCache.get(file)
  if (e === undefined) {
    if (!fs.existsSync(file)) return null // not cached: assets may still be on their way
    const b = fs.readFileSync(file)
    if (b.toString('latin1', 1, 4) !== 'PNG') return null
    e = { w: b.readUInt32BE(16), h: b.readUInt32BE(20), b }
    pngCache.set(file, e)
  }
  if (wantPixels && e.impure === undefined) e.impure = countImpure(e.b)
  return e
}

function countImpure(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], type = b[25]
  if (depth !== 8 || b[28]) return -1
  let plte, trns
  const idat = []
  for (let o = 8; o < b.length; ) {
    const n = b.readUInt32BE(o), k = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n)
    if (k === 'PLTE') plte = d
    if (k === 'tRNS') trns = d
    if (k === 'IDAT') idat.push(d)
    o += 12 + n
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]
  const st = w * ch
  let prev = Buffer.alloc(st), bad = 0
  for (let y = 0, o = 0; y < h; y++) {
    const f = raw[o++]
    const cur = Buffer.from(raw.subarray(o, o + st))
    o += st
    for (let i = 0; i < st; i++) {
      const a = i >= ch ? cur[i - ch] : 0, u = prev[i], c = i >= ch ? prev[i - ch] : 0
      let p = 0
      if (f === 1) p = a
      else if (f === 2) p = u
      else if (f === 3) p = (a + u) >> 1
      else if (f === 4) {
        const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c)
        p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c
      }
      cur[i] = (cur[i] + p) & 255
    }
    for (let x = 0; x < w; x++) {
      const i = x * ch
      let g, bl, al = 255
      if (type === 3) {
        const k = cur[i]
        g = plte[k * 3 + 1]
        bl = plte[k * 3 + 2]
        if (trns && k < trns.length) al = trns[k]
      } else if (type === 0 || type === 4) {
        g = bl = cur[i]
        if (type === 4) al = cur[i + 1]
      } else {
        g = cur[i + 1]
        bl = cur[i + 2]
        if (type === 6) al = cur[i + 3]
      }
      if (al && (g || bl)) bad++
    }
    prev = cur
  }
  return bad
}
