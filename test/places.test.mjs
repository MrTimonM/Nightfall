// Typed coordinates, and the generated time zone table against Node's own ICU data.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCoords, looksNumeric, guessOffset, zoneByName, zoneFromCode } from '../lib/logic/places.js'
import { TIMEZONES } from '../lib/data/timezones.js'
import { offsetMinAt, localParts, localToUtc, isValidZone } from '../lib/time/zones.js'

test('coordinates are read the ways people type them', () => {
  const ok = {
    '23.81, 90.41': [23.81, 90.41], '23.81,90.41': [23.81, 90.41], '23.81 90.41': [23.81, 90.41], ' -33.87 , 151.21 ': [-33.87, 151.21],
    '33.87S 151.21E': [-33.87, 151.21], '33.87S151.21E': [-33.87, 151.21], '40.7° N, 74° W': [40.7, -74], '74W, 40.7N': [40.7, -74], '23,81 90,41': [23.81, 90.41],
    '23,90': [23, 90], '-0.0001,-0': [-0.0001, 0], '90, -180': [90, -180], '23.81, 90.': [23.81, 90],
  }
  for (const t in ok) assert.deepEqual(parseCoords(t), { lat: ok[t][0], lon: ok[t][1] }, t)
  for (const t of ['', null, undefined, '23.81', '91, 0', '0, 181', '1 2 3', 'Dhaka', '1N 2S', '1E 2W', '1.2.3, 4', '--1, 2', ',', '1e3, 4']) assert.equal(parseCoords(t), null, String(t))
  for (const t of ['23.81, 90.41', '23.81', '-5', '91,0']) assert.equal(looksNumeric(t), true, t)
  for (const t of ['Dhaka', 'New', 'Area 51', '']) assert.equal(looksNumeric(t), false, t)
})

test('the offset guess keeps the watch offset nearby and follows longitude far away', () => {
  assert.equal(guessOffset(90.41, 360), 360)
  assert.equal(guessOffset(77.2, 330), 330)
  assert.equal(guessOffset(-74, 360), -300)
  assert.equal(guessOffset(180, 360), 720)
})

// One formatter per zone keeps this fast.
function icu(tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
  return (t) => {
    const m = /GMT(?:([+-])(\d\d):(\d\d))?/.exec(f.formatToParts(t).find((x) => x.type === 'timeZoneName').value)
    return m[1] ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + +m[3]) : 0
  }
}

test('every listed zone is valid and agrees with ICU through 2027 and 2028', () => {
  const differs = []
  let checked = 0
  for (const code in TIMEZONES) {
    const zone = zoneFromCode(code)
    assert.equal(isValidZone(zone), true, code)
    for (const name of TIMEZONES[code].split(' ')) {
      assert.deepEqual(zoneByName(name, TIMEZONES), zone)
      let at
      try {
        at = icu(name)
      } catch (e) {
        continue // a name this ICU does not know
      }
      checked++
      for (let t = Date.UTC(2027, 0, 3); t < Date.UTC(2029, 0, 1); t += 12 * 86400000) {
        if (offsetMinAt(zone, t) === at(t)) continue
        differs.push(name)
        break
      }
    }
  }
  assert.ok(checked > 450, String(checked))
  // The table is from IANA 2026f. These places changed their rules after 2026c, which older Node versions carry.
  const newer = ['America/Havana', 'Cuba', 'America/Rainy_River', 'America/Winnipeg', 'Canada/Central', 'America/Inuvik']
  assert.deepEqual(differs.filter((n) => process.versions.tz > '2026c' || !newer.includes(n)), [])
  assert.equal(zoneByName('Asia/Dha', TIMEZONES), null)
  assert.equal(zoneByName('Asia/Dhaka Asia/Thimphu', { 360: 'Asia/Dhaka' }), null)
})

test('listed changes: local time to UTC round trip, skipped and repeated hours', () => {
  for (const name of ['Africa/Cairo', 'Asia/Jerusalem', 'Australia/Lord_Howe', 'Africa/Casablanca']) {
    const zone = zoneByName(name, TIMEZONES)
    assert.equal(zone.kind, 'table', name)
    for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2028, 0, 1); t += 3600000) {
      const p = localParts(t, zone)
      const back = localToUtc(p.y, p.mo, p.d, p.h, p.mi, zone)
      // A repeated time gives its first occurrence, never a different clock reading.
      assert.ok(back === t || (back < t && t - back <= 3600000), name + ' ' + new Date(t).toISOString())
      assert.deepEqual([localParts(back, zone).h, localParts(back, zone).mi], [p.h, p.mi])
    }
  }
  // Cairo 2027: clocks go forward at 00:00 on Friday 30 April.
  const cairo = zoneByName('Africa/Cairo', TIMEZONES)
  const p = localParts(localToUtc(2027, 4, 30, 0, 30, cairo), cairo)
  assert.deepEqual([p.d, p.h, p.mi], [30, 1, 30])
})

test('damaged change lists are refused', () => {
  const z = (moves, offsetMin = 60) => ({ kind: 'table', offsetMin, moves })
  assert.equal(isValidZone(z([])), true)
  for (const bad of [z(null), z([1]), z([5, 60, 4, 0]), z([1, NaN]), z([1, 9999]), z([], NaN), z(Array(100).fill(1))]) assert.equal(isValidZone(bad), false)
})
