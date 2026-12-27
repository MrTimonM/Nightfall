import test from 'node:test'
import assert from 'node:assert/strict'
import { offsetMinAt, localParts, localToUtc, fmtTime, fmtDate, zoneLabel, isValidZone } from '../lib/time/zones.js'

const HOUR = 3600000
const rule = (r, stdMin) => ({ kind: 'rule', rule: r, stdMin })
const fixed = (offsetMin) => ({ kind: 'fixed', offsetMin })

// Independent reference: Node's own ICU time zone data (tests only; the watch has no Intl).
function icuOffset(tz, utc) {
  const p = {}
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  for (const x of f.formatToParts(utc)) p[x.type] = +x.value
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utc) / 60000)
}

const CASES = [
  ['Europe/Oslo', rule('EU', 60)], ['Europe/London', rule('EU', 0)], ['Atlantic/Canary', rule('EU', 0)],
  ['Europe/Athens', rule('EU', 120)], ['America/New_York', rule('US', -300)], ['America/Los_Angeles', rule('US', -480)],
  ['Australia/Sydney', rule('AU', 600)], ['Australia/Adelaide', rule('AU', 570)],
  ['Pacific/Auckland', rule('NZ', 720)], ['America/Santiago', rule('CL', -240)],
]
for (const [tz, zone] of CASES) {
  test(`${tz} matches ICU all year and to the minute at each transition`, () => {
    for (const y of [2024, 2026, 2027, 2028]) {
      let prev = Date.UTC(y, 0, 1)
      let changes = 0
      for (let t = prev; t < Date.UTC(y + 1, 0, 1); t += 6 * HOUR) {
        assert.equal(offsetMinAt(zone, t), icuOffset(tz, t), new Date(t).toISOString())
        if (offsetMinAt(zone, t) !== offsetMinAt(zone, prev)) {
          changes++
          let a = prev, b = t
          while (b - a > 60000) {
            const m = a + Math.floor((b - a) / 120000) * 60000
            if (offsetMinAt(zone, m) === offsetMinAt(zone, a)) a = m; else b = m
          }
          for (const x of [b - 60000, b]) assert.equal(offsetMinAt(zone, x), icuOffset(tz, x), new Date(x).toISOString())
        }
        prev = t
      }
      assert.equal(changes, 2)
    }
  })
}

test('local to UTC round trip through a whole year, hourly', () => {
  for (const [, zone] of CASES) {
    for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2028, 0, 1); t += HOUR) {
      const p = localParts(t, zone)
      const back = localToUtc(p.y, p.mo, p.d, p.h, p.mi, zone)
      // Only the second pass of the repeated autumn hour may differ, by exactly one hour.
      if (back !== t) {
        assert.equal(t - back, HOUR)
        assert.notEqual(offsetMinAt(zone, t), offsetMinAt(zone, back))
      }
    }
  }
})

test('skipped and repeated wall times', () => {
  const oslo = rule('EU', 60)
  assert.equal(localToUtc(2027, 3, 28, 2, 30, oslo), Date.UTC(2027, 2, 28, 1, 30))
  assert.equal(fmtTime(localToUtc(2027, 3, 28, 2, 30, oslo), oslo), '03:30')
  assert.equal(localToUtc(2027, 10, 31, 2, 30, oslo), Date.UTC(2027, 9, 31, 0, 30))
  assert.equal(localToUtc(2027, 3, 28, 12, 0, oslo) - localToUtc(2027, 3, 27, 12, 0, oslo), 23 * HOUR)
  assert.equal(localToUtc(2027, 10, 31, 12, 0, oslo) - localToUtc(2027, 10, 30, 12, 0, oslo), 25 * HOUR)
})

test('Dhaka midnight, leap day, date line, day overflow', () => {
  assert.equal(localToUtc(2027, 6, 15, 0, 0, fixed(360)), Date.UTC(2027, 5, 14, 18))
  assert.equal(localParts(Date.UTC(2028, 1, 28, 18), fixed(360)).key, '2028-02-29')
  assert.equal(localToUtc(2028, 2, 28 + 2, 0, 0, fixed(0)), Date.UTC(2028, 2, 1))
  const t = Date.UTC(2027, 0, 1, 10, 30)
  assert.equal(localParts(t, fixed(840)).key, '2027-01-02')
  assert.equal(localParts(t, fixed(-660)).key, '2026-12-31')
})

test('formatting', () => {
  const t = Date.UTC(2027, 5, 14, 19, 20)
  assert.equal(fmtTime(t, fixed(360)), '01:20')
  assert.equal(fmtTime(t, fixed(360), true), '1:20 AM')
  assert.equal(fmtTime(Date.UTC(2027, 0, 1, 0, 5), fixed(0), true), '12:05 AM')
  assert.equal(fmtTime(Date.UTC(2027, 0, 1, 12, 5), fixed(0), true), '12:05 PM')
  assert.equal(fmtTime(null, fixed(0)), '--:--')
  assert.equal(fmtDate(t, fixed(360)), 'Tue 15 Jun')
  assert.equal(localParts(t, fixed(360)).dow, 2)
  assert.equal(zoneLabel(fixed(360), t), 'UTC+6')
  assert.equal(zoneLabel(fixed(-210), t), 'UTC-3:30')
  assert.equal(zoneLabel(fixed(0), t), 'UTC')
  assert.equal(zoneLabel(rule('EU', 60), t), 'UTC+2')
})

test('unusable zones are detected and read as UTC', () => {
  for (const z of [null, {}, { kind: 'rule', stdMin: 0, rule: 'XX' }, { kind: 'rule', stdMin: 0, rule: 'toString' }, { kind: 'fixed', offsetMin: NaN }]) {
    assert.equal(isValidZone(z), false)
    assert.equal(offsetMinAt(z, 0), 0)
  }
})
