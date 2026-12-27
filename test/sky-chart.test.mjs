import test from 'node:test'
import assert from 'node:assert/strict'
import {
  projectAltAz, clipSegment, prepareSky, baseFrame, detailFrame, placeLabel, rectsOverlap, rectInCircle,
  stepTime, snapTime, rulerTicks, skyState, starRadius,
} from '../lib/logic/sky-chart.js'
import { makeSkyFrame, coreAt, galToEquVec } from '../lib/astro/index.js'

const g = { cx: 240, cy: 200, R: 180 }
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`)
const at = (alt, az, x, y) => {
  const p = projectAltAz(alt, az, g)
  near(p.x, x)
  near(p.y, y)
}
const enu = (alt, az) => {
  const r = Math.PI / 180
  return [Math.cos(alt * r) * Math.sin(az * r), Math.cos(alt * r) * Math.cos(az * r), Math.sin(alt * r)]
}
const DHAKA = { lat: 23.8103, lon: 90.4125 }
const SYDNEY = { lat: -33.8688, lon: 151.2093 }
const T0 = Date.UTC(2027, 5, 14, 18, 0)

test('north is up, east is left, zenith is the centre', () => {
  at(90, 0, 240, 200)
  at(0, 0, 240, 20)
  at(0, 90, 60, 200)
  at(0, 180, 240, 380)
  at(0, 270, 420, 200)
  at(45, 90, 150, 200)
  assert.equal(projectAltAz(-0.1, 10, g), null)
})

test('a segment is clipped at the horizon circle and never wraps', () => {
  assert.equal(clipSegment(enu(-5, 10), enu(-20, 40), g), null)
  const s = clipSegment(enu(20, 100), enu(-20, 100), g)
  near(Math.hypot(s[2] - g.cx, s[3] - g.cy), g.R)
  const p = projectAltAz(0, 100, g)
  near(s[2], p.x)
  near(s[3], p.y)
  // azimuth 359 -> 1 stays short
  const w = clipSegment(enu(30, 359), enu(30, 1), g)
  assert.ok(Math.hypot(w[0] - w[2], w[1] - w[3]) < 6)
  // one end exactly on the horizon
  assert.ok(clipSegment(enu(0, 50), enu(10, 50), g).every(Number.isFinite))
})

function fakeSky() {
  const core = galToEquVec(0, 0)
  const STARS = []
  for (let l = 0; l < 360; l += 10) STARS.push(...galToEquVec(l, 20), l % 30 === 0 ? 1 : 4)
  const PLANE = []
  for (let l = 0; l < 360; l += 3) PLANE.push(...galToEquVec(l, 0), l === 0 ? 1 : 0.3, 8)
  const LINES = []
  for (let i = 0; i < 35; i++) LINES.push(i, i + 1)
  return { STARS, LINES, PLANE, DUST: [...core, 3, ...core.map((v) => -v), 1] }
}

test('frame agrees with coreAt for two hemispheres and stays inside the horizon', () => {
  const sky = prepareSky(fakeSky())
  for (const [site, utc] of [[DHAKA, T0], [SYDNEY, Date.UTC(2027, 6, 1, 13)]]) {
    const M = makeSkyFrame(utc, site)
    const c = coreAt(utc, site)
    const want = projectAltAz(c.altDeg, c.azDeg, g)
    const d = detailFrame(sky, M, g)
    assert.equal(d.dust.length, 3, 'the antipode is below the horizon')
    near(d.dust[0], want.x, 0.3) // galactic (0,0) is 0.07 degrees from Sgr A*
    near(d.dust[1], want.y, 0.3)
    for (const step of [1, 4]) {
      const f = baseFrame(sky, M, g, step)
      assert.ok(f.band.length > 0 && f.stars.length > 0 && f.lines.length > 0)
      for (let i = 0; i < f.band.length; i += 5) {
        assert.ok(Math.hypot(f.band[i] - g.cx, f.band[i + 1] - g.cy) <= g.R + 1e-6)
        assert.ok(f.band[i + 4] >= 0 && f.band[i + 4] <= 1)
      }
      for (let i = 0; i < f.lines.length; i += 4) {
        const [x1, y1, x2, y2] = f.lines.slice(i, i + 4)
        assert.ok(Math.hypot(x1 - x2, y1 - y2) < 45, 'no line crosses the chart')
        assert.ok(Math.hypot(x1 - g.cx, y1 - g.cy) <= g.R + 1e-6)
      }
    }
  }
})

test('the core stands south of the zenith in Dhaka at the demo instant', () => {
  const c = coreAt(T0, DHAKA)
  const p = projectAltAz(c.altDeg, c.azDeg, g)
  assert.ok(p.y > g.cy + 60)
})

test('every star is drawn once: base and faint do not overlap', () => {
  const data = fakeSky()
  data.LINES = [0, 1]
  const sky = prepareSky(data, 2)
  assert.deepEqual([...sky.base, ...sky.faint].sort((a, b) => a - b), [...Array(36).keys()])
  assert.ok(sky.base.includes(1), 'a faint figure end belongs to the base')
})

test('label goes right, then left, avoids busy areas, or is dropped', () => {
  const c = { cx: 240, cy: 240, r: 230 }
  const fits = (r) => rectInCircle(r, c)
  const right = placeLabel(240, 200, 26, 140, 34, [], fits)
  assert.ok(right.x > 240)
  const left = placeLabel(400, 200, 26, 140, 34, [], fits)
  assert.ok(left.x + 140 < 400)
  const busy = [{ x: 260, y: 150, w: 200, h: 100 }]
  const q = placeLabel(240, 200, 26, 140, 34, busy, fits)
  assert.ok(!rectsOverlap({ x: q.x, y: q.y, w: 140, h: 34 }, busy[0]))
  assert.equal(placeLabel(240, 200, 26, 140, 34, [{ x: 0, y: 0, w: 480, h: 480 }], fits), null)
  for (let a = 0; a < 360; a += 15) {
    const x = 240 + 170 * Math.sin((a * Math.PI) / 180)
    const y = 200 + 170 * Math.cos((a * Math.PI) / 180)
    const p = placeLabel(x, y, 26, 140, 34, [], fits)
    if (p) assert.ok(fits({ x: p.x, y: p.y, w: 140, h: 34 }))
  }
})

test('time steps land on local ten-minute marks', () => {
  const t = Date.UTC(2027, 0, 1, 10, 3)
  assert.equal(stepTime(t, 1, 0), Date.UTC(2027, 0, 1, 10, 10))
  assert.equal(stepTime(t, -1, 0), Date.UTC(2027, 0, 1, 10, 0))
  assert.equal(stepTime(Date.UTC(2027, 0, 1, 10, 10), 1, 0), Date.UTC(2027, 0, 1, 10, 20))
  assert.equal(stepTime(Date.UTC(2027, 0, 1, 10, 10), -1, 0), Date.UTC(2027, 0, 1, 10, 0))
  // Nepal, UTC+5:45: 10:03Z is 15:48 local, the next mark is 15:50 = 10:05Z
  assert.equal(stepTime(t, 1, 345), Date.UTC(2027, 0, 1, 10, 5))
  assert.equal(snapTime(t, 345), Date.UTC(2027, 0, 1, 10, 5))
  assert.equal(snapTime(Date.UTC(2027, 0, 1, 23, 56), 0), Date.UTC(2027, 0, 2))
})

test('ruler ticks: centre, spacing and hour marks', () => {
  const t = rulerTicks(Date.UTC(2027, 0, 1, 10, 0), 0, 12, 120)
  assert.equal(t.length / 2, 21)
  const pairs = []
  for (let i = 0; i < t.length; i += 2) pairs.push([Math.round(t[i]), t[i + 1]])
  assert.deepEqual(pairs.find((p) => p[0] === 0), [0, 2])
  assert.deepEqual(pairs.find((p) => p[0] === 36), [36, 1])
  assert.deepEqual(pairs.find((p) => p[0] === 72), [72, 2])
  assert.deepEqual(pairs.find((p) => p[0] === -72), [-72, 2])
})

test('sky words and star sizes', () => {
  assert.equal(skyState(5), 'daylight')
  assert.equal(skyState(-10), 'twilight')
  assert.equal(skyState(-18), '')
  let last = 99
  for (let m = -1.5; m < 5; m += 0.5) {
    assert.ok(starRadius(m) <= last)
    last = starRadius(m)
  }
})
