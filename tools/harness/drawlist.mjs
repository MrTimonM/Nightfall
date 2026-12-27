// Turns the mock widget tree into drawing primitives (device px), hit boxes and layout findings.
import path from 'node:path'
import { E } from './session.mjs'
import { layoutText, textWidth, missingGlyphs, pngInfo, LINE, INK_TOP, INK_BOTTOM } from './media.mjs'

const num = (v, d = 0) => (Number.isFinite(v) ? v : d)
const S_CORNER = 48 // assumed corner radius of the rectangular screen

export function buildDrawList(s) {
  const out = { prims: [], hits: [], texts: [], buttons: [], images: [], missing: [], colors: [], contentHeight: s.dev.height, notes: [] }
  const page = s.page
  if (!page) return out
  const note = (m) => out.notes.includes(m) || out.notes.push(m)
  const color = (c, where) => {
    c = num(c, 0xffffff) & 0xffffff
    out.colors.push([c, where])
    return c
  }

  function img(src, where) {
    if (!src) return null
    const file = path.join(s.assets, src)
    const info = pngInfo(file)
    if (!info) {
      if (!out.missing.includes(src)) out.missing.push(src)
      return { file: null, w: 0, h: 0 }
    }
    out.images.push({ src, file, where })
    return { file, w: info.w, h: info.h }
  }

  function text(sink, o, ctx) {
    const size = num(o.text_size, 24)
    const lay = layoutText(o.text, size, o.w, o.mode)
    const lh = size * LINE + num(o.line_space)
    const H = lay.lines.length * lh
    const top = o.av === E.align.CENTER_V ? o.y + (o.h - H) / 2 : o.av === E.align.BOTTOM ? o.y + o.h - H : o.y
    const lines = lay.lines.map((l, i) => ({
      t: l.text,
      x: o.ah === E.align.CENTER_H ? o.x + (o.w - l.width) / 2 : o.ah === E.align.RIGHT ? o.x + o.w - l.width : o.x,
      y: top + i * lh,
      w: l.width,
    }))
    const c = color(o.color, `${o.kind} "${o.text}"`)
    sink.push({ k: 'text', size, color: c, alpha: num(o.alpha, 255), lines, box: o.kind === 'TEXT' ? [o.x, o.y, o.w, o.h] : null })
    if (!String(o.text).trim() || o.alpha === 0) return
    const miss = missingGlyphs(o.text)
    if (miss.length) note(`"${o.text}": ${miss.map((x) => x + ' U+' + x.codePointAt(0).toString(16)).join(', ')} may not exist in the watch font`)
    out.texts.push({
      text: String(o.text), kind: o.kind, size, truncated: lay.truncated, visible: ctx.visible,
      overflow: o.kind === 'TEXT' && lines.length * size * (lines.length > 1 ? 1.15 : 1) > o.h + 1,
      tooWide: lines.some((l) => l.w > o.w + 1 && o.w > 0),
      rects: lines.filter((l) => l.t.trim()).map((l) => [ctx.ox + l.x, ctx.oy + l.y + size * INK_TOP, l.w, size * (INK_BOTTOM - INK_TOP)]),
      scroll: ctx.scroll,
    })
  }

  function walk(list, sink, ctx) {
    for (const w of list) {
      if (!w.visible) continue
      const p = w.p
      const x = num(p.x), y = num(p.y)
      let ww = num(p.w), hh = num(p.h)
      const label = `${w.type}${p.text ? ` "${p.text}"` : p.src ? ` ${p.src}` : ''}`
      const alpha = num(p.alpha, 255)
      let click = null
      switch (w.type) {
        case 'TEXT': {
          const m = p.text_style === undefined ? 'none' : { [E.text_style.WRAP]: 'wrap', [E.text_style.CHAR_WRAP]: 'char', [E.text_style.ELLIPSIS]: 'ellipsis', [E.text_style.NONE]: 'none' }[p.text_style]
          text(sink, { kind: 'TEXT', text: p.text ?? '', text_size: p.text_size, x, y, w: ww, h: hh, ah: p.align_h, av: p.align_v, mode: m, color: p.color, alpha, line_space: p.line_space }, ctx)
          break
        }
        case 'IMG': {
          const i = img(p.src, label)
          if (!i) break
          const scale = p.auto_scale && ww && hh && i.w ? [ww / i.w, hh / i.h] : null
          if (!ww) ww = i.w
          if (!hh) hh = i.h
          if (i.file && !scale && !num(p.angle) && !num(p.pos_x) && !num(p.pos_y) && (Math.abs(ww - i.w) > 1 || Math.abs(hh - i.h) > 1))
            note(`IMG ${p.src} is ${i.w}x${i.h} but its box is ${ww}x${hh}: without auto_scale it is ${ww < i.w || hh < i.h ? 'cropped' : 'drawn at natural size'}, not resized`)
          sink.push({ k: 'img', file: i.file, x, y, w: ww || 20, h: hh || 20, px: num(p.pos_x), py: num(p.pos_y), angle: num(p.angle), cx: num(p.center_x, ww / 2), cy: num(p.center_y, hh / 2), scale, alpha })
          break
        }
        case 'BUTTON': {
          const src = p.normal_src && img(p.normal_src, label)
          if (src) sink.push({ k: 'img', file: src.file, x, y, w: ww = ww > 0 ? ww : src.w, h: hh = hh > 0 ? hh : src.h, px: 0, py: 0, angle: 0, cx: 0, cy: 0, alpha })
          else if (p.normal_color !== undefined) sink.push({ k: 'rect', x, y, w: ww, h: hh, r: num(p.radius), color: color(p.normal_color, label), alpha })
          if (p.press_color !== undefined) color(p.press_color, label + ' pressed')
          if (p.text) {
            text(sink, { kind: 'BUTTON', text: p.text, text_size: p.text_size, x, y, w: ww, h: hh, ah: E.align.CENTER_H, av: E.align.CENTER_V, mode: 'none', color: p.color, alpha }, ctx)
          }
          out.buttons.push({ label, rect: [ctx.ox + x, ctx.oy + y, ww, hh], r: num(p.radius), scroll: ctx.scroll, filled: !!(src || p.normal_color) })
          click = typeof p.click_func === 'function' ? () => p.click_func(w.api) : null
          break
        }
        case 'FILL_RECT':
          sink.push({ k: 'rect', x, y, w: ww, h: hh, r: num(p.radius), color: color(p.color, label), alpha })
          break
        case 'STROKE_RECT':
          sink.push({ k: 'srect', x, y, w: ww, h: hh, r: num(p.radius), lw: num(p.line_width, 1), color: color(p.color, label), alpha })
          break
        case 'CIRCLE':
          sink.push({ k: 'ell', cx: num(p.center_x), cy: num(p.center_y), rx: num(p.radius), ry: num(p.radius), color: color(p.color, label), alpha })
          break
        case 'ARC':
          // 0 degrees is three o'clock, clockwise.
          sink.push({ k: 'arc', x, y, w: ww, h: hh, a0: num(p.start_angle), a1: num(p.end_angle), lw: num(p.line_width, 1), color: color(p.color, label), alpha })
          break
        case 'ARC_PROGRESS': {
          // 0 degrees is twelve o'clock.
          const r = num(p.radius), lv = p.level === undefined ? 1 : p.level / 100
          const a0 = num(p.start_angle) - 90
          sink.push({ k: 'arc', x: num(p.center_x) - r, y: num(p.center_y) - r, w: 2 * r, h: 2 * r, a0, a1: a0 + (num(p.end_angle) - num(p.start_angle)) * lv, lw: num(p.line_width, 1), color: color(p.color, label), alpha })
          break
        }
        case 'CANVAS': {
          const kids = []
          for (const o of w.ops) canvasOp(kids, o, label, { ...ctx, ox: ctx.ox + x, oy: ctx.oy + y })
          sink.push({ k: 'layer', x, y, w: ww, h: hh, alpha, items: kids })
          break
        }
        case 'GROUP':
        case 'VIRTUAL_CONTAINER':
        case 'GROUP_VIEW':
        case 'VIEW_CONTAINER': {
          const kids = []
          const view = w.type === 'VIEW_CONTAINER'
          const before = out.hits.length
          const range = view && p.scroll_enable !== 0 && p.scroll_enable !== false ? Math.max(0, extent(w.children) - hh) : 0
          walk(w.children, kids, { ox: ctx.ox + x, oy: ctx.oy + y - w.scrollY, visible: ctx.visible, scroll: range ? { up: range, box: [ctx.ox + x, ctx.oy + y, ww, hh] } : ctx.scroll })
          sink.push({ k: 'layer', x, y, w: view ? ww : s.dev.width * 2, h: view ? hh : Math.max(hh, extent(w.children), 1), alpha: 255, dy: -w.scrollY, items: kids, clip: view })
          if (view) out.hits.splice(before, 0, hit(w, ctx, x, y, ww, hh, label, null))
          else if (w.listeners.size) out.hits.splice(before, 0, hit(w, ctx, x, y, ww, hh, label, null))
          continue
        }
        case 'SCROLL_LIST':
          scrollList(w, sink, ctx, x, y, ww, hh, label)
          continue
        case 'SLIDE_SWITCH': {
          const bg = img(p.checked ? p.select_bg : p.unselect_bg, label), knob = img(p.slide_src, label)
          if (bg) sink.push({ k: 'img', file: bg.file, x, y, w: bg.w || ww, h: bg.h || hh, px: 0, py: 0, angle: 0, cx: 0, cy: 0, alpha })
          if (knob) sink.push({ k: 'img', file: knob.file, x: x + num(p.checked ? p.slide_select_x : p.slide_un_select_x), y: y + num(p.slide_y, (hh - knob.h) / 2), w: knob.w, h: knob.h, px: 0, py: 0, angle: 0, cx: 0, cy: 0, alpha })
          click = () => {
            p.checked = !p.checked
            p.checked_change_func?.(w.api, p.checked)
          }
          break
        }
        case 'PAGE_SCROLLBAR':
        case 'PAGE_INDICATOR':
          break
        default:
          note(`${w.type} is not drawn by the harness`)
          sink.push({ k: 'srect', x, y, w: ww, h: hh, r: 0, lw: 2, color: 0xff00ff, alpha: 255 })
      }
      if (w.type === 'CIRCLE') out.hits.push(hit(w, ctx, num(p.center_x) - num(p.radius), num(p.center_y) - num(p.radius), 2 * num(p.radius), 2 * num(p.radius), label, click))
      else out.hits.push(hit(w, ctx, x, y, ww, hh, label, click))
    }
  }

  const hit = (w, ctx, x, y, ww, hh, label, click) => ({ widget: w, x: ctx.ox + x, y: ctx.oy + y, w: ww, h: hh, label, click, enable: w.enable })

  function scrollList(w, sink, ctx, x, y, ww, hh, label) {
    const p = w.p, kids = []
    const rows = (p.data_array || []).slice(0, p.data_count ?? Infinity)
    const typeOf = (d, idx) => {
      const tc = (p.data_type_config || []).find((c) => idx >= c.start && idx <= c.end)
      const id = d.type_id ?? tc?.type_id
      return (p.item_config || []).find((c) => c.type_id === id) || (p.item_config || [])[0]
    }
    const height = rows.reduce((n, d, i) => n + num(typeOf(d, i)?.item_height) + num(p.item_space), 0)
    let yy = -w.scrollY
    rows.forEach((d, idx) => {
      const cfg = typeOf(d, idx)
      if (!cfg) return
      const total = { up: Math.max(0, height - hh), from: w.scrollY, box: [ctx.ox + x, ctx.oy + y, ww, hh] }
      const c2 = { ...ctx, ox: ctx.ox + x, oy: ctx.oy + y + yy, scroll: total }
      const items = [{ k: 'rect', x: 0, y: 0, w: ww, h: cfg.item_height, r: num(cfg.item_bg_radius), color: color(cfg.item_bg_color, label), alpha: 255 }]
      for (const v of cfg.fill_view || []) items.push({ k: 'rect', x: num(v.x), y: num(v.y), w: v.w, h: v.h, r: num(v.radius), color: color(d[v.key], label), alpha: num(v.alpha, 255) })
      for (const v of cfg.image_view || []) {
        const i = img(d[v.key], label)
        if (i) items.push({ k: 'img', file: i.file, x: num(v.x), y: num(v.y), w: num(v.w, i.w), h: num(v.h, i.h), px: 0, py: 0, angle: 0, cx: 0, cy: 0, alpha: 255 })
      }
      for (const v of cfg.text_view || []) text(items, { kind: 'TEXT', text: d[v.key] ?? '', text_size: v.text_size, x: num(v.x), y: num(v.y), w: v.w, h: v.h, ah: v.align_h ?? E.align.CENTER_H, av: v.align_v ?? E.align.CENTER_V, mode: v.text_style === E.text_style.WRAP ? 'wrap' : 'ellipsis', color: v.color }, c2)
      kids.push({ k: 'layer', x: 0, y: yy, w: ww, h: cfg.item_height, alpha: 255, items })
      out.hits.push(hit(w, ctx, x, y + yy, ww, cfg.item_height, `${label}[${idx}]`, () => p.item_click_func?.(w.api, idx, 'item')))
      yy += cfg.item_height + num(p.item_space)
    })
    sink.push({ k: 'layer', x, y, w: ww, h: hh, alpha: 255, items: kids, clip: true })
    out.listHeight = y + yy + w.scrollY
  }

  function canvasOp(sink, o, label, ctx) {
    const alpha = num(o.alpha, 255), lw = num(o.line_width, 1)
    const c = () => color(o.color, `${label} ${o.op}`)
    switch (o.op) {
      case 'drawPixel': return void sink.push({ k: 'rect', x: o.x, y: o.y, w: 1, h: 1, r: 0, color: c(), alpha })
      case 'drawLine': return void sink.push({ k: 'line', p: [[o.x1, o.y1], [o.x2, o.y2]], lw, color: c(), alpha })
      case 'drawRect': return void sink.push({ k: 'rect', x: o.x, y: o.y, w: o.w, h: o.h, r: num(o.radius), color: c(), alpha })
      case 'strokeRect': return void sink.push({ k: 'srect', x: o.x, y: o.y, w: o.w, h: o.h, r: num(o.radius), lw, color: c(), alpha })
      case 'drawCircle': return void sink.push({ k: 'ell', cx: o.center_x, cy: o.center_y, rx: o.radius, ry: o.radius, color: c(), alpha })
      case 'strokeCircle': return void sink.push({ k: 'sell', cx: o.center_x, cy: o.center_y, rx: o.radius, ry: o.radius, lw, color: c(), alpha })
      case 'drawEllipse': return void sink.push({ k: 'ell', cx: o.center_x, cy: o.center_y, rx: o.radius_x, ry: o.radius_y, color: c(), alpha })
      case 'strokeEllipse': return void sink.push({ k: 'sell', cx: o.center_x, cy: o.center_y, rx: o.radius_x, ry: o.radius_y, lw, color: c(), alpha })
      case 'strokeArc': return void sink.push({ k: 'arc', x: o.x, y: o.y, w: o.w, h: o.h, a0: num(o.start_angle), a1: num(o.end_angle), lw, color: c(), alpha })
      case 'drawArc': return void sink.push({ k: 'pie', x: o.x, y: o.y, w: o.w, h: o.h, a0: num(o.start_angle), a1: num(o.end_angle), color: c(), alpha })
      case 'drawPoly': return void sink.push({ k: 'poly', p: (o.data_array || []).map((q) => [q.x, q.y]), color: c(), alpha })
      case 'strokePoly': {
        const q = (o.data_array || []).map((r) => [r.x, r.y])
        return void sink.push({ k: 'line', p: q.length ? [...q, q[0]] : q, lw, color: c(), alpha })
      }
      case 'drawImage': {
        const i = img(o.image, label)
        if (!i) return
        if (i.file && (Math.abs(num(o.w, i.w) - i.w) > 1 || Math.abs(num(o.h, i.h) - i.h) > 1)) note(`canvas drawImage ${o.image}: ${o.w}x${o.h} differs from the file (${i.w}x${i.h}); drawn at natural size here, scaling on the watch is unverified`)
        return void sink.push({ k: 'img', file: i.file, x: o.x, y: o.y, w: i.w || num(o.w, 20), h: i.h || num(o.h, 20), px: 0, py: 0, angle: 0, cx: 0, cy: 0, alpha })
      }
      case 'drawText': {
        const size = num(o.text_size, 24), w = textWidth(o.text, size)
        return void text(sink, { kind: 'CANVAS', text: o.text, text_size: size, x: o.x, y: o.y, w: w + 2, h: size * LINE, mode: 'none', color: o.color, alpha }, ctx)
      }
      case 'clear': return void sink.push({ k: 'clear', x: o.x, y: o.y, w: o.w, h: o.h })
      default: note(`canvas.${o.op} is not drawn by the harness`)
    }
  }

  out.contentHeight = Math.max(s.dev.height, Math.round(extent(page.widgets)))
  const range = page.locked ? 0 : out.contentHeight - s.dev.height
  walk(page.widgets, out.prims, { ox: 0, oy: -page.scrollY, visible: true, scroll: range ? { up: range, box: null } : null })
  out.scrollY = page.scrollY
  return out
}

/** Lowest edge of a widget list. A pure black trailing background does not extend the page by itself. */
function extent(list) {
  let m = 0
  for (const w of list) {
    if (!w.visible) continue
    const p = w.p
    const b = w.type === 'CIRCLE' ? num(p.center_y) + num(p.radius) : num(p.y) + (w.type === 'GROUP' ? Math.max(num(p.h), extent(w.children)) : num(p.h))
    m = Math.max(m, b)
  }
  return m
}

// ---- audit ----------------------------------------------------------------
/** Largest distance (px) by which a rounded box leaves the visible screen; <= 0 is fully visible. */
export function outside(dev, [x, y, w, h], r = 0) {
  r = Math.min(r, w / 2, h / 2)
  const cs = [[x + r, y + r], [x + w - r, y + r], [x + r, y + h - r], [x + w - r, y + h - r]]
  if (dev.round) return Math.max(...cs.map(([a, b]) => Math.hypot(a - dev.width / 2, b - dev.height / 2) + r)) - dev.width / 2
  const edge = Math.max(-x, -y, x + w - dev.width, y + h - dev.height)
  const R = S_CORNER
  return Math.max(edge, ...cs.map(([a, b]) => {
    const qx = Math.max(R - a, a - (dev.width - R)), qy = Math.max(R - b, b - (dev.height - R))
    return qx > 0 && qy > 0 ? Math.hypot(qx, qy) + r - R : -1
  }))
}

/** A box on a scrolling page is fine when some scroll position shows it completely. */
function bestOutside(s, d, rect, r, scroll) {
  if (!scroll) return outside(s.dev, rect, r)
  let best = Infinity
  const at = scroll.box ? scroll.from || 0 : d.scrollY
  for (let sy = 0; sy <= scroll.up; sy += 6) {
    const y = rect[1] + at - sy
    if (y > s.dev.height) continue
    if (y + rect[3] < 0) break
    best = Math.min(best, outside(s.dev, [rect[0], y, rect[2], rect[3]], r))
  }
  const y = rect[1] + at - scroll.up
  return Math.min(best, outside(s.dev, [rect[0], y, rect[2], rect[3]], r))
}

export function audit(s, { tolerance = 1.5 } = {}) {
  const d = buildDrawList(s)
  const f = { clipped: [], truncated: [], overflow: [], overlaps: [], smallTargets: [], missing: d.missing, notes: d.notes, impure: [] }
  for (const t of d.texts) {
    const by = Math.max(...t.rects.map((r) => bestOutside(s, d, r, 0, t.scroll)))
    if (by > tolerance) f.clipped.push(`text "${t.text}" leaves the screen by ${by.toFixed(0)} px`)
    if (t.truncated) f.truncated.push(t.text)
    if (t.overflow) f.overflow.push(`"${t.text}" needs more height than its box`)
    if (t.tooWide) f.overflow.push(`"${t.text}" is wider than its ${t.kind}`)
  }
  for (const b of d.buttons) {
    if (b.filled) {
      const by = bestOutside(s, d, b.rect, b.r, b.scroll)
      if (by > tolerance) f.clipped.push(`${b.label} leaves the screen by ${by.toFixed(0)} px`)
    }
    if (Math.min(b.rect[2], b.rect[3]) < (s.dev.width / 480) * 48) f.smallTargets.push(`${b.label} ${b.rect[2]}x${b.rect[3]}`)
  }
  for (let i = 0; i < d.texts.length; i++)
    for (let j = i + 1; j < d.texts.length; j++) {
      const hit = d.texts[i].rects.some((a) => d.texts[j].rects.some((b) => Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) > 3 && Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) > 3))
      if (hit) f.overlaps.push(`"${d.texts[i].text}" x "${d.texts[j].text}"`)
    }
  for (const [c, where] of d.colors) if (c & 0x00ffff) f.impure.push(`${where}: #${c.toString(16).padStart(6, '0')}`)
  const seen = new Set()
  for (const i of d.images) {
    if (seen.has(i.src)) continue
    seen.add(i.src)
    if (pngInfo(i.file, true).impure > 0) f.impure.push(`image ${i.src} has green/blue pixels`)
  }
  f.impure = [...new Set(f.impure)]
  return f
}
