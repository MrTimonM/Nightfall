import test from 'node:test'
import assert from 'node:assert/strict'
import { turnErrorDeg, createHeadingFilter, createAligner } from '../lib/logic/heading.js'

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`)

test('turn error takes the short way; positive is right', () => {
  near(turnErrorDeg(2, 358), 4)
  near(turnErrorDeg(358, 2), -4)
  near(turnErrorDeg(90, 80), 10)
  near(turnErrorDeg(720 + 5, -5), 10)
  assert.equal(Math.abs(turnErrorDeg(180, 0)), 180)
  assert.equal(turnErrorDeg(10, 10), 0)
})

test('smoothing crosses north without swinging through south', () => {
  for (const [from, to] of [[358, 2], [2, 358]]) {
    const f = createHeadingFilter()
    let h = f.push(from, 0)
    near(h, from)
    let prev = h
    for (let t = 50; t <= 2000; t += 50) {
      h = f.push(to, t)
      assert.ok(Math.abs(turnErrorDeg(h, 0)) <= 2.0001, `went to ${h}`)
      assert.ok(Math.sign(turnErrorDeg(h, prev) || 0) !== -Math.sign(turnErrorDeg(to, from)))
      prev = h
    }
    near(turnErrorDeg(h, to), 0, 0.01)
  }
})

test('smoothing does not depend on the sample rate, and reduces jitter', () => {
  const run = (dt) => { const f = createHeadingFilter(); f.push(0, 0); let h; for (let t = dt; t <= 200; t += dt) h = f.push(20, t); return h }
  near(run(20), run(100), 0.3)
  const f = createHeadingFilter()
  let worst = 0
  for (let i = 0; i < 100; i++) { const h = f.push(90 + (i % 2 ? 6 : -6), i * 50); if (i > 20) worst = Math.max(worst, Math.abs(h - 90)) }
  assert.ok(worst < 2, `${worst}`)
})

test('filter forgets on unusable, stale or backward input', () => {
  const f = createHeadingFilter()
  f.push(10, 0)
  for (const bad of ['INVALID', NaN, null, undefined]) assert.equal(f.push(bad, 50), null)
  near(f.push(200, 60), 200)
  near(f.push(300, 60 + 5000), 300)
  near(f.push(100, 10), 100)
  f.reset()
  near(f.push(45, 20), 45)
  f.reset()
  f.push(0, 0)
  near(f.push(180, 200 * Math.LN2), 180, 1e-6) // exact opposites cancel: newest wins
})

const feed = (a, errs, t0 = 0, dt = 100, usable = true) => errs.map((errDeg, i) => a.update({ errDeg, tMs: t0 + i * dt, usable }))
const pulses = (r) => r.filter((x) => x.pulse).length

test('aligns only after 600 ms inside the band, with one pulse', () => {
  const r = feed(createAligner(), Array(30).fill(4))
  assert.equal(r.findIndex((x) => x.aligned), 6)
  assert.equal(r.findIndex((x) => x.pulse), 6)
  assert.equal(pulses(r), 1)
  assert.equal(feed(createAligner(), [5, 5, 5, 5, 5, 5, 5]).at(-1).aligned, true)
  assert.ok(feed(createAligner(), Array(30).fill(5.1)).every((x) => !x.aligned))
})

test('oscillation at the entry and exit thresholds neither flickers nor buzzes', () => {
  assert.ok(feed(createAligner(), Array.from({ length: 100 }, (_, i) => (i % 3 ? 4.8 : 5.2))).every((x) => !x.aligned && !x.pulse))
  const a = createAligner()
  feed(a, Array(8).fill(0))
  const r = feed(a, Array.from({ length: 100 }, (_, i) => (i % 2 ? 9.9 : -5.5)), 800)
  assert.ok(r.every((x) => x.aligned))
  assert.equal(pulses(r), 0)
  assert.equal(feed(a, [10.1], 10800)[0].aligned, false)
})

test('three second cooldown between pulses', () => {
  const a = createAligner()
  assert.equal(pulses(feed(a, Array(7).fill(0), 0)), 1) // pulse at 600
  a.update({ errDeg: 20, tMs: 700, usable: true })
  const again = feed(a, Array(8).fill(0), 800)
  assert.equal(again.at(-1).aligned, true)
  assert.equal(pulses(again), 0)
  a.update({ errDeg: 20, tMs: 3000, usable: true })
  assert.equal(pulses(feed(a, Array(8).fill(0), 3100)), 1)
})

test('unusable, stale or NaN input drops alignment and restarts the dwell', () => {
  for (const bad of [{ errDeg: 0, usable: false }, { errDeg: NaN, usable: true }, { errDeg: null, usable: true }]) {
    const a = createAligner()
    assert.equal(feed(a, Array(8).fill(0)).at(-1).aligned, true)
    assert.deepEqual(a.update({ ...bad, tMs: 800 }), { aligned: false, pulse: false })
    const r = feed(a, Array(8).fill(0), 900)
    assert.equal(r[5].aligned, false)
    assert.equal(r[6].aligned, true)
    assert.equal(pulses(r), 0) // still cooling down
  }
  const s = createAligner()
  s.update({ errDeg: 0, tMs: 0, usable: true })
  assert.equal(s.update({ errDeg: 0, tMs: 5000, usable: true }).aligned, false)
  const c = createAligner()
  feed(c, Array(5).fill(0))
  c.reset()
  assert.equal(feed(c, Array(5).fill(0), 500).at(-1).aligned, false)
})
