// Positions against Skyfield + JPL DE421 and against astropy. Fixtures: tools/make_fixtures.py.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as A from '../lib/astro/index.js'

const fx = JSON.parse(readFileSync(new URL('./fixtures/astro-positions.json', import.meta.url), 'utf8'))
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tolerance ${tol})`)
const max = (list) => list.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const turn = (a, b) => A.wrap180(a - b)
// Azimuth is undefined at the zenith and nadir, so compare it only below 85 deg.
const azUsable = (alt) => Math.abs(alt) < A.OVERHEAD_ALT_DEG

test('core, Sun and Moon against Skyfield, 14 sites, 2026-2030', (t) => {
  const e = { coreAlt: [], coreAz: [], sunAlt: [], sunAz: [], moonAlt: [], moonAz: [], illum: [], phase: [] }
  for (const [id, utc, ca, cz, sa, sz, ma, mz, illum, phase] of fx.positions) {
    const site = fx.sites[id]
    const c = A.coreAt(utc, site)
    const s = A.sunAt(utc, site)
    const m = A.moonAt(utc, site)
    e.coreAlt.push(c.altDeg - ca)
    e.sunAlt.push(s.altDeg - sa)
    e.moonAlt.push(m.altDeg - ma)
    if (azUsable(ca)) e.coreAz.push(turn(c.azDeg, cz))
    if (azUsable(sa)) e.sunAz.push(turn(s.azDeg, sz))
    if (azUsable(ma)) e.moonAz.push(turn(m.azDeg, mz))
    e.illum.push(m.illum - illum)
    e.phase.push(turn(m.phaseDeg, phase))
  }
  assert.ok(fx.positions.length >= 800)
  t.diagnostic('samples ' + fx.positions.length)
  for (const k of Object.keys(e)) t.diagnostic(`max error ${k}: ${max(e[k]).toFixed(4)}`)
  assert.ok(max(e.coreAlt) <= 0.5 && max(e.coreAz) <= 0.5)
  assert.ok(max(e.sunAlt) <= 1 && max(e.sunAz) <= 1)
  assert.ok(max(e.moonAlt) <= 1 && max(e.moonAz) <= 1)
  // Regression guard, much tighter than the product targets above.
  assert.ok(max(e.coreAlt) <= 0.02 && max(e.sunAlt) <= 0.03 && max(e.moonAlt) <= 0.05)
  assert.ok(max(e.illum) <= 0.01)
  assert.ok(max(e.phase) <= 0.5)
})

test('core, Sun and Moon altitude against astropy', (t) => {
  const e = [[], [], [], []]
  for (const [id, utc, ca, cz, sa, ma] of fx.astropy) {
    const site = fx.sites[id]
    const c = A.coreAt(utc, site)
    e[0].push(c.altDeg - ca)
    if (azUsable(ca)) e[1].push(turn(c.azDeg, cz))
    e[2].push(A.sunAt(utc, site).altDeg - sa)
    e[3].push(A.moonAt(utc, site).altDeg - ma)
  }
  t.diagnostic(`samples ${fx.astropy.length}; max errors core alt/az, sun, moon: ${e.map((x) => max(x).toFixed(4)).join(' ')}`)
  assert.ok(max(e[0]) <= 0.5 && max(e[1]) <= 0.5 && max(e[2]) <= 1 && max(e[3]) <= 1)
})

test('any J2000 direction: equToHoriz and makeSkyFrame agree with Skyfield', (t) => {
  let worst = 0
  for (const [id, utc, ra, dec, alt, az] of fx.stars) {
    const site = fx.sites[id]
    const h = A.equToHoriz(ra, dec, utc, site)
    worst = Math.max(worst, Math.abs(h.altDeg - alt), azUsable(alt) ? Math.abs(turn(h.azDeg, az)) : 0)
    const r = Math.PI / 180
    const v = [Math.cos(dec * r) * Math.cos(ra * r), Math.cos(dec * r) * Math.sin(ra * r), Math.sin(dec * r)]
    const M = A.makeSkyFrame(utc, site)
    const enu = [0, 3, 6].map((i) => M[i] * v[0] + M[i + 1] * v[1] + M[i + 2] * v[2])
    near(enu[0], Math.sin(az * r) * Math.cos(alt * r), 0.003, 'east')
    near(enu[1], Math.cos(az * r) * Math.cos(alt * r), 0.003, 'north')
    near(enu[2], Math.sin(alt * r), 0.003, 'up')
  }
  t.diagnostic(`samples ${fx.stars.length}; max error ${worst.toFixed(4)}`)
  assert.ok(worst <= 0.5)
})

test('Dhaka, 2027-06-15 00:00 local: core in the south at about 37 deg', () => {
  const [, utc, alt, az] = fx.positions[0]
  assert.equal(utc, Date.UTC(2027, 5, 14, 18))
  const c = A.coreAt(utc, fx.sites.dhaka)
  near(c.altDeg, alt, 0.05, 'alt')
  near(c.azDeg, az, 0.05, 'az')
  assert.equal(A.compassPoint(c.azDeg), 'south')
  assert.equal(c.overhead, false)
})

test('Dhaka at local midnight near the December solstice: core below the horizon', () => {
  const [, utc, alt] = fx.positions[1]
  assert.ok(alt < 0)
  assert.ok(A.coreAt(utc, fx.sites.dhaka).altDeg < -30)
})

test('galactic frame', () => {
  for (const [l, b, x, y, z] of fx.galactic) {
    const v = A.galToEquVec(l, b)
    near(v[0], x, 2e-6, `x l=${l} b=${b}`)
    near(v[1], y, 2e-6, `y l=${l} b=${b}`)
    near(v[2], z, 2e-6, `z l=${l} b=${b}`)
  }
  // Sgr A* sits at l = 359.944, b = -0.046.
  const v = A.galToEquVec(359.9442, -0.0462)
  near(A.wrap360((Math.atan2(v[1], v[0]) * 180) / Math.PI), A.SGR_A.raDeg, 0.001, 'ra')
  near((Math.asin(v[2]) * 180) / Math.PI, A.SGR_A.decDeg, 0.001, 'dec')
})

test('zenith is reported as overhead', () => {
  // At latitude -29 the core passes within a fraction of a degree of the zenith.
  const site = { lat: -29.0, lon: 0 }
  let best = null
  for (let u = Date.UTC(2027, 5, 14, 12); u < Date.UTC(2027, 5, 15, 12); u += 60000) {
    const c = A.coreAt(u, site)
    if (!best || c.altDeg > best.altDeg) best = c
  }
  assert.ok(best.altDeg > 89.8 && best.overhead)
  assert.ok(best.azDeg >= 0 && best.azDeg < 360)
})

test('poles, date line and angle helpers', () => {
  for (const lat of [90, -90]) {
    for (const f of [A.coreAt, A.sunAt, A.moonAt]) {
      const h = f(Date.UTC(2028, 1, 29), { lat, lon: 0 })
      assert.ok(isFinite(h.altDeg) && isFinite(h.azDeg))
    }
  }
  const u = Date.UTC(2027, 0, 1)
  near(A.coreAt(u, { lat: -17, lon: 180 }).azDeg, A.coreAt(u, { lat: -17, lon: -180 }).azDeg, 1e-9, 'lon 180 = -180')
  assert.equal(A.wrap360(-1e-20), 0)
  assert.equal(A.wrap360(725), 5)
  assert.equal(A.wrap180(181), -179)
  assert.equal(A.wrap180(180), -180)
  assert.equal(A.compassPoint(359), 'north')
  assert.equal(A.compassPoint(135), 'southeast')
  assert.equal(A.compassPoint(-90), 'west')
  assert.equal(A.julianDate(Date.UTC(2000, 0, 1, 12)), 2451545)
  // Meeus example 12.a: 1987 April 10, 0h UT, mean sidereal time 13h 10m 46.3668s.
  near(A.lstDeg(Date.UTC(1987, 3, 10), 0), 15 * (13 + 10 / 60 + 46.3668 / 3600), 1e-4, 'gmst')
})

test('phase names follow a lunation in order', () => {
  const site = { lat: 0, lon: 0 }
  const seen = []
  for (let u = Date.UTC(2027, 0, 7, 21); u < Date.UTC(2027, 1, 5); u += 3600000) {
    const m = A.moonAt(u, site)
    assert.equal(m.waxing, m.phaseDeg < 180)
    if (seen[seen.length - 1] !== m.phaseName) seen.push(m.phaseName)
  }
  assert.deepEqual(seen, ['New Moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full Moon',
    'Waning gibbous', 'Last quarter', 'Waning crescent'])
})
