import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { STARS, STAR_NAMES, LINES, PLANE, DUST } from '../lib/data/sky.js'

const at = (rel) => fileURLToPath(new URL('../' + rel, import.meta.url))
const RAD = Math.PI / 180
const vec = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)]
const sepDeg = (a, b) => (2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2))) / RAD
const row = (arr, i, n) => arr.slice(i * n, i * n + n)
const nStars = STARS.length / 4

test('flat arrays have whole rows and unit vectors', () => {
  for (const [name, arr, n] of [['STARS', STARS, 4], ['PLANE', PLANE, 5], ['DUST', DUST, 4]]) {
    assert.equal(arr.length % n, 0, name)
    for (let i = 0; i < arr.length; i += n) {
      const len = Math.hypot(arr[i], arr[i + 1], arr[i + 2])
      assert.ok(Math.abs(len - 1) < 2e-4, `${name}[${i / n}] length ${len}`)
    }
  }
  assert.ok(nStars >= 250 && nStars <= 300, `${nStars} stars`)
  assert.equal(PLANE.length / 5, 120)
  assert.equal(DUST.length / 4, 350)
})

test('the 250 brightest stars come first, in magnitude order, without duplicates', () => {
  for (let i = 1; i < 250; i++) assert.ok(STARS[i * 4 + 3] >= STARS[i * 4 - 1])
  for (let i = 0; i < nStars; i++) {
    for (let j = 0; j < i; j++) assert.ok(sepDeg(row(STARS, i, 4), row(STARS, j, 4)) > 0.04, `${i} and ${j}`)
  }
})

test('well-known stars land where the committed catalogue says', () => {
  const rows = readFileSync(at('tools/data/bright_stars.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','))
  for (const [name, hr] of [['Sirius', 2491], ['Vega', 7001], ['Antares', 6134], ['Polaris', 424], ['Kaus Australis', 6879]]) {
    const cat = rows.find((r) => Number(r[0]) === hr)
    const index = Object.keys(STAR_NAMES).find((k) => STAR_NAMES[k] === name)
    assert.ok(cat && index !== undefined, name)
    const [ra, dec] = cat.slice(-3, -1).map(Number)
    assert.ok(sepDeg(row(STARS, Number(index), 4), vec(ra, dec)) < 0.01, name)
  }
  assert.equal(STAR_NAMES[0], 'Sirius')
})

test('names and lines point at existing stars', () => {
  for (const k of Object.keys(STAR_NAMES)) assert.ok(Number(k) < nStars, k)
  assert.equal(LINES.length % 2, 0)
  const seen = new Set()
  for (let i = 0; i < LINES.length; i += 2) {
    const [a, b] = [LINES[i], LINES[i + 1]]
    for (const n of [a, b]) assert.ok(Number.isInteger(n) && n >= 0 && n < nStars)
    assert.notEqual(a, b)
    const key = Math.min(a, b) + '-' + Math.max(a, b)
    assert.ok(!seen.has(key), 'repeated segment ' + key)
    seen.add(key)
    assert.ok(sepDeg(row(STARS, a, 4), row(STARS, b, 4)) < 32, 'segment too long ' + key)
  }
})

test('galactic plane passes Sgr A* near l = 0 and is a great circle', () => {
  assert.ok(sepDeg(row(PLANE, 0, 5), vec(266.4168, -29.0078)) < 0.1)
  const pole = vec(192.85948, 27.12825)
  for (let i = 0; i < 120; i++) {
    const p = row(PLANE, i, 5)
    assert.ok(Math.abs(p[0] * pole[0] + p[1] * pole[1] + p[2] * pole[2]) < 2e-4)
    assert.ok(Math.abs(sepDeg(p, row(PLANE, (i + 1) % 120, 5)) - 3) < 0.02)
    assert.ok(p[3] >= 0 && p[3] <= 1 && p[4] > 0)
  }
  // longitude increases towards Cygnus: Deneb is near l = 84
  const deneb = Number(Object.keys(STAR_NAMES).find((k) => STAR_NAMES[k] === 'Deneb'))
  assert.ok(sepDeg(row(PLANE, 28, 5), row(STARS, deneb, 4)) < 3)
})

test('dust is denser near the core than on the opposite side', () => {
  const core = vec(266.4168, -29.0078)
  let near = 0
  let far = 0
  for (let i = 0; i < 350; i++) {
    const d = row(DUST, i, 4)
    assert.ok([0, 1, 2, 3].includes(d[3]))
    const s = sepDeg(d, core)
    if (s < 45) near++
    if (s > 135) far++
  }
  assert.ok(near > 4 * far, `${near} near, ${far} far`)
})

// ---- images ----
const SIZES = {
  icon: [248, 248, 124, 124], sky_header: [480, 270, 390, 219], crescent: [40, 40, 32, 32], nav_small: [34, 34, 28, 28],
  finder_ticks: [480, 250, 390, 203], finder_index: [28, 34, 22, 28], arrow: [200, 200, 162, 162],
  target: [72, 72, 58, 58], core_target: [72, 72, 58, 58], fade_bottom: [480, 210, 390, 171],
  glow_a: [96, 96, 78, 78], glow_b: [64, 64, 52, 52], glow_c: [40, 40, 32, 32],
}
for (const n of ['list', 'moon', 'pin', 'gear', 'red', 'demo', 'info', 'back']) SIZES['ic_' + n] = [44, 44, 36, 36]

/** Minimal decoder for the 8-bit RGBA, non-interlaced PNGs that Pillow writes. */
function decode(file) {
  const b = readFileSync(file)
  assert.equal(b.toString('latin1', 1, 4), 'PNG', file)
  const w = b.readUInt32BE(16)
  const h = b.readUInt32BE(20)
  assert.deepEqual([b[24], b[25], b[28]], [8, 6, 0], file + ' must be 8-bit RGBA')
  const parts = []
  for (let p = 8; p < b.length; ) {
    const n = b.readUInt32BE(p)
    if (b.toString('latin1', p + 4, p + 8) === 'IDAT') parts.push(b.subarray(p + 8, p + 8 + n))
    p += 12 + n
  }
  const raw = inflateSync(Buffer.concat(parts))
  const stride = w * 4
  const px = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    const type = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      const a = x >= 4 ? px[i - 4] : 0
      const u = y ? px[i - stride] : 0
      const c = x >= 4 && y ? px[i - stride - 4] : 0
      const pa = Math.abs(u - c)
      const pb = Math.abs(a - c)
      const pc = Math.abs(a + u - 2 * c)
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? u : c
      px[i] = raw[y * (stride + 1) + 1 + x] + [0, a, u, (a + u) >> 1, paeth][type]
    }
  }
  return { w, h, px }
}

for (const [shape, o] of [['r', 0], ['s', 2]]) {
  test(`common.${shape}: every contract image exists at the right size, red variants are red only`, () => {
    for (const [name, size] of Object.entries(SIZES)) {
      for (const dir of ['', 'red/']) {
        const rel = `assets/common.${shape}/${dir}${name}.png`
        assert.ok(existsSync(at(rel)), rel)
        const { w, h, px } = decode(at(rel))
        assert.deepEqual([w, h], [size[o], size[o + 1]], rel)
        assert.equal(w % 2, 0, rel + ' width must be even')
        let other = 0
        let seen = 0
        for (let i = 0; i < px.length; i += 4) {
          other |= px[i + 1] | px[i + 2]
          seen |= px[i + 3]
        }
        if (dir) assert.equal(other, 0, rel + ' has green or blue')
        assert.ok(seen > 0, rel + ' is empty')
      }
    }
  })

  test(`common.${shape}: sky_header ends in black, the arrow stays within 68 units of its centre`, () => {
    for (const dir of ['', 'red/']) {
      const sky = decode(at(`assets/common.${shape}/${dir}sky_header.png`))
      for (let i = (sky.h - 1) * sky.w * 4; i < sky.px.length; i += 4) {
        assert.deepEqual([...sky.px.subarray(i, i + 4)], [0, 0, 0, 255])
      }
      const { w, h, px } = decode(at(`assets/common.${shape}/${dir}arrow.png`))
      let reach = 0
      for (let i = 0; i < w * h; i++) {
        if (px[i * 4 + 3] > 8) reach = Math.max(reach, Math.hypot((((i % w) + 0.5) * 200) / w - 100, ((Math.floor(i / w) + 0.5) * 200) / h - 100))
      }
      assert.ok(reach > 60 && reach <= 68, `arrow reaches ${reach}`)
    }
  })
}
