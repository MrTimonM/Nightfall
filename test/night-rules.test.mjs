// Selection rules, weather, rollover, search and awkward dates and places.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as N from '../lib/astro/night.js'
import { coreAt, sunAt, moonAt } from '../lib/astro/index.js'
import { localParts } from '../lib/time/zones.js'

const MIN = 60000
const HOUR = 3600000
const fixed = (h) => ({ kind: 'fixed', offsetMin: h * 60 })
const DHAKA = { name: 'Dhaka', lat: 23.8103, lon: 90.4125, zone: fixed(6) }
const TROMSO = { name: 'Tromsø', lat: 69.6492, lon: 18.9553, zone: { kind: 'rule', stdMin: 60, rule: 'EU' } }
const SVALBARD = { name: 'Svalbard', lat: 78.2232, lon: 15.6267, zone: { kind: 'rule', stdMin: 60, rule: 'EU' } }
const LONDON = { name: 'London', lat: 51.5074, lon: -0.1278, zone: { kind: 'rule', stdMin: 0, rule: 'EU' } }
const nightOf = (site, y, mo, d) => N.observingNight(Date.UTC(y, mo - 1, d, 20) - site.zone.offsetMin * MIN, site.zone)
const hours = (night, fn) => {
  const out = []
  for (let u = night.startUtc; u <= night.endUtc; u += HOUR) out.push({ utc: u, cloudPct: fn(u) })
  return out
}
// The Moon sets during this night, leaving a moonlit part and a Moon-free part.
const JUN14 = nightOf(DHAKA, 2027, 6, 14)

test('every minute of a window meets its own conditions', () => {
  const sites = [DHAKA, { lat: -33.87, lon: 151.21, zone: fixed(10) }, { lat: -77.84, lon: 166.69, zone: fixed(12) }]
  for (const site of sites) {
    for (let i = 0; i < 12; i++) {
      const r = N.analyseNight(N.addNights(JUN14, i * 30, site.zone), site, {})
      for (const w of r.windows) {
        assert.ok(w.endUtc - w.startUtc >= N.MIN_WINDOW_MS)
        assert.ok(w.startUtc >= r.night.startUtc && w.endUtc <= r.night.endUtc)
        assert.ok(w.peakUtc >= w.startUtc && w.peakUtc <= w.endUtc)
        for (let u = w.startUtc + MIN; u < w.endUtc - MIN; u += 5 * MIN) {
          assert.ok(sunAt(u, site).altDeg <= -17.99)
          const alt = coreAt(u, site).altDeg
          assert.ok(alt >= 9.99 && alt <= w.peakAltDeg + 0.01)
          if (w.moonFree) assert.ok(moonAt(u, site).altDeg < -0.8)
        }
      }
    }
  }
})

test('a Moon-free stretch is chosen over a longer moonlit one', () => {
  const r = N.analyseNight(JUN14, DHAKA, {})
  assert.equal(r.reason, 'ok')
  assert.equal(r.windows.length, 2)
  assert.equal(r.window, r.windows[0])
  assert.equal(r.window.moonFree, true)
  assert.equal(r.windows[1].moonFree, false)
  assert.ok(r.windows[1].endUtc - r.windows[1].startUtc > r.window.endUtc - r.window.startUtc)
  assert.equal(r.weatherUsed, false)
  assert.equal(r.window.cloudPct, null)
})

test('moonlit when the Moon is up throughout', () => {
  const r = N.analyseNight(nightOf(DHAKA, 2027, 6, 18), DHAKA, {})
  assert.equal(r.reason, 'moonlit')
  assert.ok(r.window.moonIllum > 0.95)
  assert.ok(r.why.some((s) => /Moon is up/.test(s)))
})

test('cloud: averages, unknown is not zero, cloudy keeps the interval', () => {
  const plain = N.analyseNight(JUN14, DHAKA, {})
  const over = N.analyseNight(JUN14, DHAKA, { clouds: hours(JUN14, () => 90) })
  assert.equal(over.reason, 'cloudy')
  assert.equal(over.window.startUtc, plain.window.startUtc)
  assert.equal(over.window.endUtc, plain.window.endUtc)
  assert.equal(over.window.cloudPct, 90)
  assert.equal(over.weatherUsed, true)

  const clear = N.analyseNight(JUN14, DHAKA, { clouds: hours(JUN14, () => 0) })
  assert.equal(clear.reason, 'ok')
  assert.equal(clear.window.cloudPct, 0)

  for (const bad of [null, undefined, NaN, -1, 101, '20']) {
    const r = N.analyseNight(JUN14, DHAKA, { clouds: hours(JUN14, () => bad) })
    assert.equal(r.window.cloudPct, null)
    assert.equal(r.weatherUsed, false)
    assert.ok(r.why.includes('Cloud is unknown for this window.'))
  }
  assert.equal(N.analyseNight(JUN14, DHAKA, { clouds: [] }).window.cloudPct, null)
  // One known hour in a longer window is under half coverage.
  const one = plain.windows[1]
  const r = N.analyseNight(JUN14, DHAKA, { clouds: [{ utc: one.startUtc + HOUR, cloudPct: 0 }] })
  assert.equal(r.windows.find((w) => !w.moonFree).cloudPct, null)
})

test('lower cloud decides only between similar windows', () => {
  // Two similar windows in one night are rare. A very low altitude limit makes them for the test:
  // in December the core then drops out after dusk and comes back before dawn.
  const site = { lat: 5, lon: 0, zone: fixed(0) }
  let found = null
  let n = N.observingNight(Date.UTC(2027, 10, 1, 20), site.zone)
  for (let i = 0; i < 120 && !found; i++) {
    const r = N.analyseNight(n, site, { minAltDeg: -40 })
    const a = r.windows[0]
    const b = r.windows[1]
    if (b && a.moonFree === b.moonFree && a.endUtc - a.startUtc - (b.endUtc - b.startUtc) < N.SIMILAR_MS) found = r
    n = N.addNights(n, 1, site.zone)
  }
  assert.ok(found, 'a night with two similar windows')
  const [a, b] = found.windows
  const inside = (w, u) => u >= w.startUtc - HOUR && u <= w.endUtc + HOUR
  const run = (ca, cb) => N.analyseNight(found.night, site, {
    minAltDeg: -40, clouds: hours(found.night, (u) => (inside(a, u) ? ca : inside(b, u) ? cb : 50))
  })
  assert.equal(run(60, 10).window.startUtc, b.startUtc)
  assert.ok(run(60, 10).why.includes('Picked for less cloud than a similar window.'))
  assert.equal(run(10, 60).window.startUtc, a.startUtc)
  assert.equal(run(25, 20).window.startUtc, a.startUtc, 'small differences are ignored')
  assert.equal(run(60, null).window.startUtc, a.startUtc, 'unknown cloud is not better')
  assert.equal(run(null, 5).window.startUtc, a.startUtc, 'nothing to compare with')
})

test('fromUtc drops past windows and falls back to moonlit time', () => {
  // 21 June 2027 in Dhaka: a short Moon-free stretch after dusk, then the Moon rises.
  const night = nightOf(DHAKA, 2027, 6, 21)
  const whole = N.analyseNight(night, DHAKA, {})
  const free = whole.windows.find((w) => w.moonFree)
  const lit = whole.windows.find((w) => !w.moonFree)
  assert.ok(free && lit && lit.startUtc >= free.endUtc)
  const later = N.analyseNight(night, DHAKA, { fromUtc: free.endUtc + MIN })
  assert.equal(later.reason, 'moonlit')
  assert.equal(later.windows.length, 1)
  assert.equal(later.window.startUtc, lit.startUtc, 'start is not clipped')
  const mid = N.analyseNight(night, DHAKA, { fromUtc: free.startUtc + 5 * MIN })
  assert.equal(mid.window.startUtc, free.startUtc)
})

test('tonight: afternoon, after midnight, and after the window', () => {
  const at = (d, h) => Date.UTC(2027, 5, d, h) - 6 * HOUR
  const day = N.tonight(at(14, 14), DHAKA, {})
  assert.equal(day.rolledOver, false)
  assert.equal(day.result.night.dateKey, '2027-06-14')
  const late = N.tonight(at(15, 2), DHAKA, {})
  assert.equal(late.rolledOver, false)
  assert.equal(late.result.night.dateKey, '2027-06-14')
  assert.ok(late.result.window.endUtc > at(15, 2))
  const morning = N.tonight(at(15, 8), DHAKA, {})
  assert.equal(morning.rolledOver, true)
  assert.equal(morning.result.night.dateKey, '2027-06-15')
  assert.ok(morning.result.window.startUtc > at(15, 8))
  // No window and no darkness: still last night at 01:00, the next night from 06:00.
  const t = (h) => Date.UTC(2027, 5, 21, h - 2)
  assert.equal(N.tonight(t(1), TROMSO, {}).result.night.dateKey, '2027-06-20')
  assert.equal(N.tonight(t(6), TROMSO, {}).result.night.dateKey, '2027-06-21')
})

test('no result is invented where there is none', () => {
  const june = N.analyseNight(N.observingNight(Date.UTC(2027, 5, 21, 20), TROMSO.zone), TROMSO, {})
  assert.equal(june.reason, 'no_darkness')
  assert.equal(june.dark, null)
  assert.equal(june.window, null)
  assert.deepEqual(june.windows, [])
  const dec = N.analyseNight(N.observingNight(Date.UTC(2027, 11, 21, 20), TROMSO.zone), TROMSO, {})
  assert.equal(dec.reason, 'core_never_rises')
  assert.ok(dec.dark)
  assert.equal(dec.coreRiseUtc, null)
  assert.equal(N.nextCoreRise(Date.UTC(2027, 5, 21), TROMSO), null)
  const low = N.analyseNight(N.observingNight(Date.UTC(2027, 3, 21, 20), LONDON.zone), LONDON, {})
  assert.equal(low.reason, 'core_low')
  assert.ok(low.maxCoreAltDeg > 9 && low.maxCoreAltDeg < 10)
  assert.ok(low.coreRiseUtc !== null)
  const winter = N.analyseNight(nightOf(DHAKA, 2027, 12, 21), DHAKA, {})
  assert.equal(winter.reason, 'no_overlap')
})

test('polar Moon states and polar night', () => {
  const states = new Set()
  let n = N.observingNight(Date.UTC(2027, 11, 5, 20), SVALBARD.zone)
  let longest = 0
  for (let i = 0; i < 28; i++) {
    const r = N.analyseNight(n, SVALBARD, {})
    states.add(r.moon.state)
    if (r.dark) longest = Math.max(longest, r.dark.endUtc - r.dark.startUtc)
    n = N.addNights(n, 1, SVALBARD.zone)
  }
  assert.ok(states.has('always_up') && states.has('always_down'))
  assert.ok(longest > 15 * HOUR)
  // South Pole region in June: dark all day, core always up at about 29 deg.
  const pole = { lat: -89.9, lon: 0, zone: fixed(0) }
  const r = N.analyseNight(N.observingNight(Date.UTC(2027, 5, 21, 20), pole.zone), pole, {})
  assert.equal(r.dark.endUtc - r.dark.startUtc, 24 * HOUR)
  assert.ok(r.window)
  assert.equal(r.coreRiseUtc, null)
  assert.equal(r.coreSetUtc, null)
  assert.equal(N.nextCoreRise(Date.UTC(2027, 5, 21), pole), null)
})

test('leap day, year end, DST length and the date line', () => {
  const n = nightOf(DHAKA, 2028, 2, 28)
  assert.equal(n.dateKey, '2028-02-28')
  assert.equal(N.addNights(n, 1, DHAKA.zone).dateKey, '2028-02-29')
  assert.equal(N.addNights(n, 2, DHAKA.zone).dateKey, '2028-03-01')
  assert.equal(N.addNights(n, -59, DHAKA.zone).dateKey, '2027-12-31')
  const spring = N.observingNight(Date.UTC(2027, 2, 27, 20), LONDON.zone)
  const autumn = N.observingNight(Date.UTC(2027, 9, 30, 20), LONDON.zone)
  assert.equal(spring.endUtc - spring.startUtc, 23 * HOUR)
  assert.equal(autumn.endUtc - autumn.startUtc, 25 * HOUR)
  // Consecutive nights join exactly, whatever the zone does.
  let a = N.observingNight(Date.UTC(2027, 0, 1), LONDON.zone)
  for (let i = 0; i < 400; i++) {
    const b = N.addNights(a, 1, LONDON.zone)
    assert.equal(a.endUtc, b.startUtc)
    a = b
  }
  // Same instant, one calendar day apart either side of the date line.
  const u = Date.UTC(2027, 5, 15, 9)
  assert.equal(N.observingNight(u, fixed(14)).dateKey, '2027-06-15')
  assert.equal(N.observingNight(u, fixed(-11)).dateKey, '2027-06-14')
  // Just before and at local noon.
  assert.equal(N.observingNight(Date.UTC(2027, 5, 15, 5, 59), fixed(6)).dateKey, '2027-06-14')
  assert.equal(N.observingNight(Date.UTC(2027, 5, 15, 6), fixed(6)).dateKey, '2027-06-15')
})

test('search: bounded batches, cancel, limits', () => {
  const from = nightOf(DHAKA, 2027, 11, 20)
  const s = N.createWindowSearch(from, DHAKA, {})
  let p = s.step(5)
  assert.deepEqual([p.done, p.result, p.searched], [false, null, 5])
  while (!p.done) p = s.step(10)
  assert.ok(p.result.window)
  // Same answer as checking night by night.
  let n = from
  let r = N.analyseNight(n, DHAKA, {})
  let count = 1
  while (!r.window) {
    n = N.addNights(n, 1, DHAKA.zone)
    r = N.analyseNight(n, DHAKA, {})
    count++
  }
  assert.equal(p.result.night.dateKey, n.dateKey)
  assert.equal(p.searched, count)
  assert.equal(s.step(10).searched, count, 'finished searches stay finished')

  const limited = N.createWindowSearch(from, DHAKA, { maxNights: 7 }).step(100)
  assert.deepEqual([limited.done, limited.result, limited.searched], [true, null, 7])
  const c = N.createWindowSearch(from, DHAKA, {})
  c.step(3)
  c.cancel()
  assert.deepEqual(c.step(50), { done: true, result: null, searched: 3 })
  const never = N.createWindowSearch(from, TROMSO, {}).step(1)
  assert.deepEqual([never.done, never.result], [true, null])
})

test('next core rise is a real upward crossing', () => {
  for (const site of [DHAKA, LONDON, { lat: -33.87, lon: 151.21 }, { lat: 1.87, lon: -157.43 }]) {
    for (let i = 0; i < 30; i++) {
      const u = Date.UTC(2027, 0, 1) + i * 12.7 * 24 * HOUR
      const t = N.nextCoreRise(u, site)
      assert.ok(t >= u && t <= u + 24 * HOUR)
      assert.ok(coreAt(t - MIN, site).altDeg < 0 && coreAt(t + MIN, site).altDeg > 0)
    }
  }
  assert.equal(N.nextCoreRise(N.nextCoreRise(Date.UTC(2027, 0, 1), DHAKA) + MIN, DHAKA, 1), null)
})

test('explanations are short and promise nothing', () => {
  for (const site of [DHAKA, LONDON, TROMSO]) {
    let n = N.observingNight(Date.UTC(2027, 0, 1, 20), site.zone)
    for (let i = 0; i < 36; i++) {
      for (const clouds of [undefined, hours(n, () => 85)]) {
        const r = N.analyseNight(n, site, { clouds })
        assert.ok(r.why.length >= 1 && r.why.length <= 5)
        for (const s of r.why) {
          assert.ok(s.length <= 64 && /\.$/.test(s), s)
          assert.ok(!/will see|you can see|guarantee|visible/i.test(s), s)
        }
      }
      n = N.addNights(n, 10, site.zone)
    }
  }
})

test('one night is cheap', (t) => {
  let n = JUN14
  for (let i = 0; i < 300; i++) n = N.addNights(n, 1, DHAKA.zone)
  const t0 = performance.now()
  for (let i = 0; i < 1000; i++) {
    N.analyseNight(n, DHAKA, {})
    n = N.addNights(n, 1, DHAKA.zone)
  }
  const per = (performance.now() - t0) / 1000
  t.diagnostic(`${per.toFixed(3)} ms per night in Node on this PC`)
  assert.ok(per < 5)
  assert.equal(localParts(n.startUtc, DHAKA.zone).h, 12)
})
