import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { horizontalField, declinationDeg, headingReference } from '../lib/logic/declination.js'

const fx = JSON.parse(readFileSync(new URL('./fixtures/wmm2025.json', import.meta.url), 'utf8'))
const diff = (a, b) => Math.abs(((a - b + 540) % 360) - 180)

test('matches every NOAA WMM2025 published test value', () => {
  assert.equal(fx.rows.length, 100)
  let maxDeg = 0, maxNt = 0
  for (const [year, alt, lat, lon, dec, x, y] of fx.rows) {
    const f = horizontalField(lat, lon, year, alt)
    const got = Math.atan2(f.east, f.north) * 180 / Math.PI
    assert.ok(diff(got, dec) <= 0.00501, `${year} ${lat},${lon}: ${got} vs ${dec}`) // published to 0.01 deg
    maxDeg = Math.max(maxDeg, diff(got, Math.atan2(y, x) * 180 / Math.PI))
    maxNt = Math.max(maxNt, Math.abs(f.north - x), Math.abs(f.east - y))
  }
  console.log(`WMM2025 max error: ${maxDeg.toExponential(2)} deg, ${maxNt.toExponential(2)} nT`)
  assert.ok(maxDeg < 1e-4)
  assert.ok(maxNt < 1e-3)
})

test('declinationDeg uses sea level and the decimal year of the instant', () => {
  const f = horizontalField(80, 0, 2027, 0)
  assert.ok(Math.abs(declinationDeg(80, 0, Date.UTC(2027, 0, 1)) - Math.atan2(f.east, f.north) * 180 / Math.PI) < 1e-9)
  // NOAA table, 0 km: 80N 0E is 1.28 deg at 2025.0 and 2.59 deg at 2027.5
  assert.ok(Math.abs(declinationDeg(80, 0, Date.UTC(2025, 0, 1)) - 1.28) < 0.006)
  assert.ok(Math.abs(declinationDeg(80, 0, Date.UTC(2027, 6, 2, 12)) - 2.59) < 0.006)
  assert.equal(declinationDeg(10, 20, Date.UTC(2035, 0, 1)), declinationDeg(10, 20, Date.UTC(2030, 0, 1)))
  assert.ok(Math.abs(declinationDeg(10, 180, 1.8e12) - declinationDeg(10, -180, 1.8e12)) < 1e-9)
  assert.ok(isFinite(declinationDeg(90, 0, 1.8e12)) && isFinite(declinationDeg(-90, 0, 1.8e12)))
  for (const a of [[NaN, 0, 0], [0, null, 0], [95, 0, 0], [0, 0, undefined]]) assert.ok(Number.isNaN(declinationDeg(...a)))
})

test('headingReference corrects once and only confirms when the reference is good enough', () => {
  const t = Date.UTC(2027, 5, 14)
  const dhaka = { lat: 23.8103, lon: 90.4125 }
  const sydney = { lat: -33.8688, lon: 151.2093 }
  const dd = declinationDeg(dhaka.lat, dhaka.lon, t)
  const ds = declinationDeg(sydney.lat, sydney.lon, t)
  assert.ok(Math.abs(dd) < 3 && ds > 10)
  assert.deepEqual(headingReference(dhaka, 'auto', t), { correctionDeg: dd, ambiguousDeg: Math.abs(dd), precise: true })
  assert.deepEqual(headingReference(sydney, 'auto', t), { correctionDeg: ds, ambiguousDeg: ds, precise: false })
  assert.deepEqual(headingReference(sydney, 'magnetic', t), { correctionDeg: ds, ambiguousDeg: 0, precise: true })
  assert.deepEqual(headingReference(sydney, 'true', t), { correctionDeg: 0, ambiguousDeg: 0, precise: true })
  assert.equal(headingReference(null, 'auto', t).precise, false)
  // Next to the north magnetic pole the horizontal field is too weak for any compass.
  assert.equal(headingReference({ lat: 86, lon: 142 }, 'magnetic', t).precise, false)
})
