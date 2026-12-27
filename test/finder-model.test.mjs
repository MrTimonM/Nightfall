import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createFinder, pickMode, turnText, createSteadyTurn, lookUpText, bearingText, arcDots, nextDark, detailRows,
  referenceText, STALE_MS, FIRST_READING_MS,
} from '../lib/logic/finder-model.js'
import { sunAt } from '../lib/astro/index.js'

const CORE = { altDeg: 32, azDeg: 180, overhead: false }
const TRUE_REF = { correctionDeg: 0, ambiguousDeg: 0, precise: true }

function finder(o = {}) {
  const f = createFinder({ site: {}, demo: false, available: true, startMs: 0, ...o })
  f.setTarget(o.core || CORE, o.sun === undefined ? -40 : o.sun)
  f.setReference(o.ref || TRUE_REF)
  return f
}
const read = (f, deg, t, calibrated = true) => f.onReading({ headingDeg: deg, calibrated, tMs: t }, t)
/** Holds a heading from t0 for ms and returns every view. */
function hold(f, deg, t0, ms) {
  const out = []
  for (let t = t0; t <= t0 + ms; t += 100) {
    read(f, deg, t)
    out.push(f.update(t))
  }
  return out
}

test('live view reads like the concept', () => {
  const f = finder()
  read(f, 168, 0)
  const v = f.update(0)
  assert.equal(v.mode, 'LIVE')
  assert.equal(v.label, 'LIVE')
  assert.equal(v.big, '12° right')
  assert.equal(v.sub, 'Look up 32°')
  assert.equal(v.arrowDeg, 12)
})

test('shortest turn across north', () => {
  const a = finder({ core: { ...CORE, azDeg: 2 } })
  read(a, 358, 0)
  assert.equal(a.update(0).big, '4° right')
  const b = finder({ core: { ...CORE, azDeg: 358 } })
  read(b, 2, 0)
  assert.equal(b.update(0).big, '4° left')
})

test('correction is applied exactly once', () => {
  const f = finder({ ref: { correctionDeg: 10, ambiguousDeg: 0, precise: true } })
  read(f, 158, 0)
  const v = f.update(0)
  assert.equal(v.headingDeg.toFixed(3), '168.000')
  assert.equal(v.big, '12° right')
})

test('aligned after the dwell, one pulse, altitude kept', () => {
  const views = hold(finder(), 178, 0, 5000)
  assert.equal(views[0].aligned, false)
  const last = views[views.length - 1]
  assert.equal(last.big, 'Facing core')
  assert.equal(last.sub, 'Look up 32°')
  assert.equal(views.filter((v) => v.pulse).length, 1)
})

test('approximate heading: softer words, never a pulse', () => {
  const f = finder({ ref: { correctionDeg: 12, ambiguousDeg: 12, precise: false } })
  const views = hold(f, 168, 0, 5000)
  const last = views[views.length - 1]
  assert.equal(last.mode, 'APPROX')
  assert.equal(last.big, 'Roughly facing core')
  assert.match(last.note, /^Settings > Compass$/)
  assert.ok(views.every((v) => !v.pulse))
  const away = hold(f, 100, 5100, 2000)
  assert.equal(away[away.length - 1].big, '~68° right')
})

test('silence for two seconds stops guidance and drops the alignment', () => {
  const f = finder()
  hold(f, 180, 0, 2000)
  assert.equal(f.update(2000 + STALE_MS).mode, 'LIVE')
  const v = f.update(2000 + STALE_MS + 1)
  assert.equal(v.mode, 'STALE')
  assert.equal(v.guiding, false)
  read(f, 180, 6000)
  assert.equal(f.update(6000).aligned, false, 'must settle again')
})

test('a still watch stays live on the heartbeat; a heading of null is stale at once', () => {
  const f = finder()
  hold(f, 150, 0, 1000)
  for (let t = 1500; t <= 9000; t += 500) {
    read(f, 150, t)
    assert.equal(f.update(t).mode, 'LIVE')
  }
  read(f, null, 9500)
  const v = f.update(9500)
  assert.equal(v.mode, 'STALE')
  assert.equal(v.guiding, false)
  read(f, 150, 10000)
  assert.equal(f.update(10000).mode, 'LIVE')
})

test('null headings before the first reading only mean waiting', () => {
  const f = finder()
  read(f, null, 500)
  assert.equal(f.update(500).mode, 'WAIT')
})

test('calibration loss is named and never guides', () => {
  const f = finder()
  read(f, 170, 2000)
  read(f, 170, 2100, false)
  const v = f.update(2100)
  assert.equal(v.mode, 'CALIBRATE')
  assert.equal(v.sub, 'Move your wrist in a figure 8')
  assert.equal(v.note, 'Core south · 180° true')
  assert.equal(v.note2, 'Look up 32°')
  assert.equal(v.guiding, false)
})

test('waits for the first reading, then offers the static instruction', () => {
  const f = finder({ core: { altDeg: 32, azDeg: 145, overhead: false } })
  assert.equal(f.update(0).mode, 'WAIT')
  const v = f.update(FIRST_READING_MS + 1)
  assert.equal(v.mode, 'MANUAL')
  assert.equal(v.big, 'Face southeast')
  assert.equal(v.sub, '145° true')
  assert.equal(v.note, 'Look up 32°')
  read(f, 145, 7000)
  assert.equal(f.update(7000).mode, 'LIVE', 'a late compass still takes over')
})

test('no compass: manual at once', () => {
  const v = finder({ available: false }).update(0)
  assert.equal(v.mode, 'MANUAL')
  assert.equal(v.guiding, false)
})

test('states that come before any heading', () => {
  assert.equal(finder({ core: { altDeg: -3, azDeg: 120 } }).update(0).mode, 'BELOW')
  assert.equal(finder({ sun: -10 }).update(0).big, 'Sky too bright')
  assert.equal(finder({ sun: 20, core: { altDeg: -3, azDeg: 120 } }).update(0).mode, 'BELOW')
  assert.equal(finder({ core: { altDeg: 88, azDeg: 10, overhead: true } }).update(0).big, 'Overhead')
  assert.equal(finder({ site: null }).update(0).mode, 'NO_SITE')
  assert.equal(pickMode({ site: {}, core: null }), 'NO_SITE')
})

test('below the horizon an aligned heading never pulses', () => {
  const f = finder({ core: { altDeg: -20, azDeg: 180, overhead: false } })
  assert.ok(hold(f, 180, 0, 4000).every((v) => v.mode === 'BELOW' && !v.pulse && !v.guiding))
})

test('demo ignores the sensor and is always labelled', () => {
  const f = finder({ demo: true })
  f.simulate(140)
  read(f, 180, 0)
  const v = f.update(0)
  assert.equal(v.label, 'DEMO')
  assert.equal(v.big, '40° right')
  f.simulate(-5)
  assert.equal(f.simulated(), 355)
})

test('restart forgets old readings', () => {
  const f = finder()
  hold(f, 180, 0, 1000)
  f.restart(1100)
  assert.equal(f.update(1100).mode, 'WAIT')
})

test('numbers do not flicker, and the side is stable behind you', () => {
  const s = createSteadyTurn()
  assert.equal(s.push(12.4).deg, 12)
  assert.equal(s.push(12.6).deg, 12)
  assert.equal(s.push(12.8).deg, 13)
  assert.equal(s.push(178).side, 1)
  assert.equal(s.push(-179).side, 1)
  assert.equal(turnText(s.push(-179)), 'Turn around')
  assert.equal(turnText(s.push(-160)), '160° left')
  assert.equal(turnText({ deg: 0, side: 1 }), 'Hold steady')
})

test('texts', () => {
  assert.equal(lookUpText(0.3), 'At the horizon')
  assert.equal(bearingText(359.7), '0° true')
  assert.equal(referenceText({ correctionDeg: 0.42, precise: true }), 'True north, +0.4° fix')
  assert.equal(referenceText({ correctionDeg: 0, precise: true }), 'True north')
  assert.equal(referenceText({ correctionDeg: 12, ambiguousDeg: 12.2, precise: false }), 'North unsure by 12°')
  const f = finder({ available: false })
  assert.equal(detailRows(f.update(0), CORE, TRUE_REF)[1], 'No heading')
})

test('dotted arc runs from the index toward the target only', () => {
  assert.deepEqual(arcDots(12, 6, 12), [])
  assert.deepEqual(arcDots(-36, 6, 12), [-6, -12, -18, -24])
  assert.ok(arcDots(170, 6, 12).every((d) => d > 0 && d <= 112))
})

test('next darkness', () => {
  const dhaka = { lat: 23.8103, lon: 90.4125 }
  const noon = Date.UTC(2027, 5, 15, 6)
  const alt = (u) => sunAt(u, dhaka).altDeg
  const t = nextDark(noon, alt, 36)
  assert.ok(alt(t) <= -18 && alt(t - 120000) > -18)
  const tromso = { lat: 69.65, lon: 18.96 }
  assert.equal(nextDark(noon, (u) => sunAt(u, tromso).altDeg, 36), null)
})
