// Nights, crossings and windows against Skyfield + JPL DE421. Fixtures: tools/make_fixtures.py.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as N from '../lib/astro/night.js'

const fx = JSON.parse(readFileSync(new URL('./fixtures/astro-nights.json', import.meta.url), 'utf8'))
const MIN = 60000
const TOL = 5 * MIN
const GRAZING = 0.02 // deg/min. Slower crossings are judged by altitude, not by time.
const GRAZING_ALT = 0.1 // deg

const siteOf = (n) => ({ id: n.site, name: n.site, ...fx.sites[n.site] })
const results = fx.nights.map((n) => {
  const site = siteOf(n)
  const night = N.observingNight(n.start + 9 * 3600000, site.zone)
  return { n, site, night, r: N.analyseNight(night, site, {}) }
})

// Compare one crossing. Returns the time error in minutes, or null for a grazing one.
function crossing(ours, ref, slope, label) {
  assert.ok(ours !== null && ours !== undefined, label + ' missing')
  const dt = Math.abs(ours - ref)
  if (slope !== null && slope < GRAZING) {
    assert.ok((dt / MIN) * slope <= GRAZING_ALT, `${label} grazing: ${dt / MIN} min at ${slope} deg/min`)
    return null
  }
  assert.ok(dt <= TOL, `${label}: off by ${dt / MIN} min`)
  return dt / MIN
}

test('night boundaries and date keys match the tz database', () => {
  for (const { n, night } of results) {
    assert.deepEqual(night, { startUtc: n.start, endUtc: n.end, dateKey: n.key }, n.site)
  }
  const hours = new Set(results.map((x) => (x.n.end - x.n.start) / 3600000))
  assert.deepEqual([...hours].sort(), [23, 24, 25])
})

test('darkness, core and Moon crossings against Skyfield', (t) => {
  const worst = { dark: 0, core: 0, moon: 0 }
  let grazing = 0
  let compared = 0
  const add = (kind, e) => {
    if (e === null) grazing++
    else {
      compared++
      worst[kind] = Math.max(worst[kind], e)
    }
  }
  for (const { n, r } of results) {
    const at = n.site + ' ' + n.key
    assert.equal(r.dark !== null, n.dark.length > 0, at + ' darkness')
    if (r.dark) {
      const d = n.dark.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
      add('dark', crossing(r.dark.startUtc, d[0], d[2], at + ' dark start'))
      add('dark', crossing(r.dark.endUtc, d[1], d[3], at + ' dark end'))
    }
    const rise = n.up.find((s) => s[0] > n.start)
    const set = n.up.find((s) => s[1] < n.end)
    assert.equal(r.coreRiseUtc !== null, !!rise, at + ' core rise')
    assert.equal(r.coreSetUtc !== null, !!set, at + ' core set')
    if (rise) add('core', crossing(r.coreRiseUtc, rise[0], rise[2], at + ' core rise'))
    if (set) add('core', crossing(r.coreSetUtc, set[1], set[3], at + ' core set'))
    assert.ok(Math.abs(r.maxCoreAltDeg - n.coreMax) < 0.05, at + ' core maximum')

    const mset = n.moonDown.find((s) => s[0] > n.start)
    const mrise = n.moonDown.find((s) => s[1] < n.end)
    assert.equal(r.moon.riseUtc !== null, !!mrise, at + ' moonrise')
    assert.equal(r.moon.setUtc !== null, !!mset, at + ' moonset')
    if (mrise) add('moon', crossing(r.moon.riseUtc, mrise[1], mrise[3], at + ' moonrise'))
    if (mset) add('moon', crossing(r.moon.setUtc, mset[0], mset[2], at + ' moonset'))
    const state = mrise && mset ? 'normal' : mset ? 'no_rise' : mrise ? 'no_set'
      : n.moonDown.length ? 'always_down' : 'always_up'
    assert.equal(r.moon.state, state, at + ' Moon state')
  }
  t.diagnostic(`nights ${results.length}, crossings ${compared}, grazing ${grazing}`)
  t.diagnostic(`max error in minutes: darkness ${worst.dark.toFixed(2)}, core ${worst.core.toFixed(2)}, Moon ${worst.moon.toFixed(2)}`)
})

// The window rules, written a second time from the document and fed with Skyfield crossings.
function referenceWindows(n) {
  const cut = (a, b) => {
    const out = []
    for (const p of a) {
      for (const q of b) {
        const s = p[0] >= q[0] ? [p[0], p[2]] : [q[0], q[2]]
        const e = p[1] <= q[1] ? [p[1], p[3]] : [q[1], q[3]]
        if (e[0] > s[0]) out.push([s[0], e[0], s[1], e[1]])
      }
    }
    return out
  }
  const long = (l) => l.filter((s) => s[1] - s[0] >= 10 * MIN)
  const base = long(cut(n.dark, n.high))
  const free = long(cut(base, n.moonDown))
  const list = free.length ? free : base
  return { best: list.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] || null, moonFree: free.length > 0 }
}

test('chosen windows against Skyfield', (t) => {
  let worst = 0
  let windows = 0
  let grazing = 0
  for (const { n, r } of results) {
    const at = n.site + ' ' + n.key
    const ref = referenceWindows(n)
    assert.equal(r.window !== null, ref.best !== null, at + ' has a window')
    if (!ref.best) continue
    windows++
    assert.equal(r.window.moonFree, ref.moonFree, at + ' Moon-free')
    assert.equal(r.reason, ref.moonFree ? 'ok' : 'moonlit', at)
    const e = [
      crossing(r.window.startUtc, ref.best[0], ref.best[2], at + ' window start'),
      crossing(r.window.endUtc, ref.best[1], ref.best[3], at + ' window end')
    ]
    for (const x of e) x === null ? grazing++ : (worst = Math.max(worst, x))
  }
  t.diagnostic(`windows ${windows} of ${results.length} nights, grazing edges ${grazing}, max error ${worst.toFixed(2)} min`)
  assert.ok(windows > 100)
})

test('reasons follow the reference geometry', () => {
  const seen = new Set()
  for (const { n, r } of results) {
    seen.add(r.reason)
    if (r.window) continue
    const want = !n.dark.length ? 'no_darkness' : n.coreMax <= 0 ? 'core_never_rises' : n.coreMax < 10 ? 'core_low' : 'no_overlap'
    assert.equal(r.reason, want, n.site + ' ' + n.key)
  }
  for (const k of ['ok', 'moonlit', 'no_darkness', 'core_never_rises', 'core_low', 'no_overlap']) {
    assert.ok(seen.has(k), 'fixtures cover ' + k)
  }
})
