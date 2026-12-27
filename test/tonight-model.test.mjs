import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as m from '../lib/logic/tonight-model.js'

const DHAKA = { kind: 'fixed', offsetMin: 360 }
const u = (s) => Date.parse(s + ':00Z')
// Night of 15 June 2027 in Dhaka: local noon 15 Jun -> noon 16 Jun.
const night = { startUtc: u('2027-06-15T06:00'), endUtc: u('2027-06-16T06:00'), dateKey: '2027-06-15' }
const win = (over) => ({
  startUtc: u('2027-06-15T19:20'), endUtc: u('2027-06-15T21:40'), peakUtc: 0, peakAltDeg: 37,
  moonFree: true, moonIllum: 0.8, cloudPct: null, ...over,
})
const res = (over) => ({ night, reason: 'ok', window: win(), weatherUsed: false, ...over })
const view = (over) => m.tonightView({
  result: res(), zone: DHAKA, siteName: 'Dhaka', h12: false,
  nowUtc: u('2027-06-15T14:00'), coreAltDeg: 5, nextRiseUtc: null, ...over,
})

test('time range in 24 h and 12 h form', () => {
  assert.equal(m.rangeText(win(), DHAKA, false), '01:20–03:40')
  assert.equal(m.rangeText(win(), DHAKA, true), '1:20–3:40 AM')
  const cross = win({ startUtc: u('2027-06-15T17:00') })
  assert.equal(m.rangeText(cross, DHAKA, true), '11:00 PM–3:40 AM')
})

test('dates: after midnight is the next morning, crossing shows both', () => {
  assert.equal(m.windowDate(win(), DHAKA), 'Wed 16 Jun')
  assert.equal(m.windowDate(win({ startUtc: u('2027-06-15T17:00') }), DHAKA), 'Tue 15–Wed 16 Jun')
  assert.equal(m.nightDate(night, DHAKA), 'Tue 15–Wed 16 Jun')
  const eom = { startUtc: u('2027-06-30T06:00'), endUtc: u('2027-07-01T06:00') }
  assert.equal(m.nightDate(eom, DHAKA), 'Wed 30 Jun–Thu 1 Jul')
})

test('midpoint stays inside the window', () => {
  assert.equal(m.midpoint(win()), u('2027-06-15T20:30'))
  const tiny = win({ startUtc: u('2027-06-15T19:21'), endUtc: u('2027-06-15T19:25') })
  const mid = m.midpoint(tiny)
  assert.ok(mid > tiny.startUtc && mid < tiny.endUtc)
})

test('tonight view matches the concept wording', () => {
  const v = view()
  assert.equal(v.title, 'Tonight')
  assert.equal(v.headline, '01:20–03:40')
  assert.equal(v.sub, 'Dark-sky window')
  assert.equal(v.place, 'Wed 16 Jun · Dhaka')
  assert.deepEqual(v.pill, { label: 'Find core', action: 'find' })
  assert.equal(view({ result: res({ weatherUsed: true }) }).sub, 'Best viewing window')
})

test('a window in progress reads from now, previews what is left', () => {
  const v = view({ nowUtc: u('2027-06-15T20:40') })
  assert.equal(v.headline, 'Now–03:40')
  assert.equal(v.place, 'Wed 16 Jun · Dhaka')
  assert.equal(v.previewUtc, u('2027-06-15T21:10'))
  assert.equal(view({ nowUtc: u('2027-06-15T20:40'), h12: true }).headline, 'Now–3:40 AM')
})

test('moonlight and cloud are stated, unknown cloud is not zero', () => {
  assert.equal(view({ result: res({ reason: 'moonlit', window: win({ moonFree: false }) }) }).sub, 'Dark-sky window · Moon 80%')
  assert.equal(view({ result: res({ reason: 'cloudy', window: win({ cloudPct: 85 }) }) }).sub, 'Clouds likely 85%')
  assert.equal(view({ result: res({ reason: 'cloudy', window: win({ cloudPct: 85, moonFree: false }) }) }).sub, 'Clouds likely 85% · Moon 80%')
  assert.equal(m.cloudText(win()), '')
  assert.equal(m.cloudText(win({ cloudPct: 0 })), 'Cloud 0%')
})

test('live guidance is not offered for a core below the horizon', () => {
  const rise = u('2027-06-15T14:30')
  assert.deepEqual(view({ coreAltDeg: -3, nextRiseUtc: rise }).pill, { label: 'Preview rise', action: 'preview', utc: rise })
  assert.equal(view({ coreAltDeg: -3, nextRiseUtc: night.endUtc }).pill.label, 'Preview window')
  assert.equal(view({ coreAltDeg: 20, result: res({ reason: 'no_darkness', window: null }) }).pill.action, 'search')
  assert.equal(view({ coreAltDeg: 20, found: true }).pill.action, 'preview')
})

test('every reason has a headline and a detail', () => {
  for (const r of ['core_low', 'core_never_rises', 'no_darkness', 'no_overlap', 'cloudy', 'moonlit', 'other']) {
    const v = view({ result: res({ reason: r, window: null }) })
    assert.ok(v.headline && v.sub)
    assert.equal(v.previewUtc, null)
    assert.match(v.place, /^Tue 15–Wed 16 Jun/)
  }
})

test('title follows the clock', () => {
  assert.equal(m.titleFor(night, u('2027-06-15T20:00'), DHAKA), 'Tonight')
  assert.equal(m.titleFor(night, u('2027-06-15T01:00'), DHAKA), 'Tonight')
  assert.equal(m.titleFor(night, u('2027-06-14T14:00'), DHAKA), 'Tomorrow')
  assert.equal(m.titleFor(night, u('2027-05-01T14:00'), DHAKA), 'Next window')
})

test('outlook rows open preview, or why without a window', () => {
  const a = m.outlookRow(res({ window: win({ cloudPct: 20 }) }), DHAKA, false)
  assert.equal(a.detail, 'Moon-free · Cloud 20%')
  assert.equal(a.page, 'page/preview')
  const b = m.outlookRow(res({ reason: 'no_darkness', window: null }), DHAKA, false)
  assert.equal(b.page, 'page/why')
  assert.ok(b.utc > night.startUtc && b.utc < night.endUtc)
})

test('forecast coverage ends at the last real value', () => {
  const hours = [{ utc: 1000, cloudPct: 3 }, { utc: u('2027-06-20T18:00'), cloudPct: 9 }, { utc: u('2027-06-21T18:00'), cloudPct: null }]
  assert.equal(m.coverageEnd(hours), u('2027-06-20T18:00'))
  assert.match(m.coverageText({ consent: true, hours, zone: DHAKA }), /ends Mon 21 Jun 00:00/)
  assert.match(m.coverageText({ consent: true, hours: null, zone: DHAKA }), /No cloud forecast/)
  assert.match(m.coverageText({ consent: null, zone: DHAKA }), /Settings/)
})

test('moon events and disc', () => {
  assert.deepEqual(m.moonEvents({ state: 'no_set', riseUtc: u('2027-06-15T19:20'), setUtc: null }, DHAKA), ['Rises Wed 01:20', 'No moonset'])
  assert.equal(m.moonEvents({ state: 'always_down' }, DHAKA)[0], 'Below the horizon')
  for (const k of [0, 0.1, 0.5, 0.75, 1]) {
    const d = m.moonDisc(k)
    // Lit area of half a disc plus or minus half the ellipse equals the fraction.
    assert.ok(Math.abs(0.5 + (d.gibbous ? 1 : -1) * d.rx / 2 - k) < 1e-9)
  }
})

test('manual steppers clamp latitude and offset, wrap longitude', () => {
  assert.equal(m.stepField('lat', 89.5, 1), 90)
  assert.equal(m.stepField('lon', 179.5, 1), -179.5)
  assert.equal(m.stepField('lon', -179.99, -0.02), 179.99)
  assert.equal(m.stepField('offset', 840, 60), 840)
  assert.equal(m.stepField('lat', 0.1, 0.2), 0.3)
  assert.equal(m.fieldText('lat', -33.87), '33.87° S')
  assert.equal(m.fieldText('lon', -70.5), '70.50° W')
  assert.equal(m.fieldText('offset', 345), 'UTC+5:45')
})

test('age text', () => {
  assert.equal(m.ageText(0, 60000), 'just now')
  assert.equal(m.ageText(0, 30 * 60000), '30 min ago')
  assert.equal(m.ageText(0, 5 * 86400000), '5 days ago')
})

function fakeSearch(hitAt, max) {
  let n = 0
  return {
    cancelled: false,
    step(k) {
      n = Math.min(max, n + k)
      const hit = hitAt && n >= hitAt
      return { done: hit || n >= max, result: hit ? { hit: true } : null, searched: n }
    },
    cancel() { this.cancelled = true },
  }
}

test('search runs in batches, stops at the limit and can be cancelled', () => {
  const run = (search, limit) => {
    const queue = []
    const log = []
    const job = m.runSearch({
      search, limit, batch: 2, later: (f) => queue.push(f),
      onProgress: (n) => log.push(n), onDone: (r, n) => log.push(['done', !!r, n]),
    })
    return { queue, log, job }
  }
  const a = run(fakeSearch(5, 400), 400)
  while (a.queue.length) a.queue.shift()()
  assert.deepEqual(a.log, [2, 4, ['done', true, 6]])

  const b = run(fakeSearch(0, 400), 10)
  while (b.queue.length) b.queue.shift()()
  assert.deepEqual(b.log.pop(), ['done', false, 10])

  const s = fakeSearch(0, 400)
  const c = run(s, 400)
  c.queue.shift()()
  c.job.cancel()
  while (c.queue.length) c.queue.shift()()
  assert.deepEqual(c.log, [2])
  assert.ok(s.cancelled)
})
