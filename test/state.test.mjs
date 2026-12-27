import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// ---- mocked watch ------------------------------------------------------------------------------
const Z = (globalThis.__zos = { disk: new Map(), offsetMin: 360, log: [] })
class Emitter {
  constructor() { this.cbs = []; this.on = 0; this.starts = 0 }
  start() { if (this.failStart) throw new Error('no'); this.on = 1; this.starts++; this.duringStart?.() }
  stop() { this.on = 0 }
  onChange(f) { this.cbs.push(f) }
  offChange(f) { this.cbs = this.cbs.filter((x) => x !== f) }
  emit() { this.cbs.slice().forEach((f) => f()) }
}
Z.Compass = class extends Emitter {
  constructor() { super(); if (Z.noCompass) throw new Error('none'); Object.assign(this, { ok: true, angle: 90 }); Z.compass = this }
  getStatus() { return this.ok }
  getDirectionAngle() { return this.angle }
}
Z.Geolocation = class extends Emitter {
  constructor() { super(); if (Z.noGps) throw new Error('none'); Object.assign(this, { status: 'V', lat: 0, lon: 0 }, Z.gpsInit); Z.gps = this }
  getStatus() { return this.status }
  getLatitude(o) { assert.equal(o.format, 'DD'); return this.lat }
  getLongitude() { return this.lon }
  getEnabled() { return Z.gpsEnabled !== false }
}
Z.Vibrator = class { start(o) { Z.log.push(['vib', o.mode]) } stop() { Z.log.push(['vibstop']) } }
Z.Time = class {
  get w() { return new Date(Date.now() + Z.offsetMin * 60000) }
  getTime() { return Date.now() }
  getFullYear() { return this.w.getUTCFullYear() }
  getMonth() { return this.w.getUTCMonth() + 1 }
  getDate() { return this.w.getUTCDate() }
  getHours() { return this.w.getUTCHours() }
  getMinutes() { return this.w.getUTCMinutes() }
  getSeconds() { return this.w.getUTCSeconds() }
}
Z.LocalStorage = class {
  setItem(k, v) { if (Z.diskFull) throw new Error('full'); Z.disk.set(k, v) }
  getItem(k, d) { return Z.disk.has(k) ? Z.disk.get(k) : d }
  removeItem(k) { Z.disk.delete(k) }
  clear() { Z.disk.clear() }
}
const call = (n) => `export const ${n} = (...a) => { globalThis.__zos.log.push(['${n}', ...a]) };`
const MOCKS = {
  '@zos/sensor': ['Compass', 'Geolocation', 'Vibrator', 'Time'].map((n) => `export const ${n} = globalThis.__zos.${n};`).join('') + 'export const VIBRATOR_SCENE_SHORT_MIDDLE = 24; export const checkSensor = (c) => globalThis.__zos.checkSensor(c);',
  '@zos/storage': 'export const LocalStorage = globalThis.__zos.LocalStorage',
  '@zos/interaction': 'export const KEY_HOME = 1; export const onDigitalCrown = (o) => { globalThis.__zos.crown = o.callback }; export const offDigitalCrown = () => { globalThis.__zos.crown = null }',
  '@zos/display': ['setPageBrightTime', 'resetPageBrightTime', 'pauseDropWristScreenOff', 'resetDropWristScreenOff'].map(call).join(''),
}
registerHooks({
  resolve: (s, c, n) => (MOCKS[s] ? { url: 'mock:' + s, shortCircuit: true } : n(s, c)),
  load: (u, c, n) => (u.startsWith('mock:') ? { format: 'module', source: MOCKS[u.slice(5)], shortCircuit: true } : n(u, c)),
})
const relaunch = () => { const app = { _options: { globalData: { cache: {} } } }; globalThis.getApp = () => app }
relaunch()

const S = await import('../lib/state/app-state.js')
const { fetchClouds } = await import('../lib/state/weather-client.js')
const { createCompass } = await import('../lib/device/compass.js')
const { requestFix } = await import('../lib/device/location.js')
const { deviceOffsetMin } = await import('../lib/device/clock.js')
const { onCrown, offCrown } = await import('../lib/device/crown.js')
const { pulse, stopHaptics } = await import('../lib/device/haptics.js')
const { keepAwake, releaseAwake } = await import('../lib/device/screen.js')
const { encodeHours } = await import('../lib/logic/weather.js')
const { offsetMinAt } = await import('../lib/time/zones.js')

const HOUR = 3600000
const manual = { id: 'm', name: 'Field', lat: 24.123456, lon: 90.654321, source: 'manual', zone: { kind: 'fixed', offsetMin: 360 }, fixUtc: null }
beforeEach(() => {
  Z.disk.clear(); Z.log.length = 0
  for (const k of ['noCompass', 'noGps', 'gpsEnabled', 'gpsInit', 'diskFull', 'checkSensor']) delete Z[k]
  Z.offsetMin = 360
  relaunch()
})

// ---- state -------------------------------------------------------------------------------------
test('first launch has no location and does not invent one', () => {
  assert.deepEqual(S.getState(), { site: null, demo: false, settings: { red: false, haptics: true, weatherConsent: null, compassRef: 'auto', h12: false } })
  const c = S.context()
  assert.equal(c.site, null)
  assert.deepEqual(c.zone, { kind: 'device', offsetMin: 360 })
  assert.ok(Math.abs(c.nowUtc() - Date.now()) < 50)
})

test('settings and site survive a relaunch; bad values are ignored', () => {
  S.saveSettings({ red: true, compassRef: 'true', h12: 'yes', haptics: 1, extra: 5 })
  assert.equal(S.setSite(manual), true)
  relaunch()
  assert.deepEqual(S.getState(), { site: manual, demo: false, settings: { red: true, haptics: true, weatherConsent: null, compassRef: 'true', h12: false } })
  for (const bad of [{ ...manual, lat: 91 }, { ...manual, lon: '90' }, { ...manual, lat: NaN }, { ...manual, zone: null }, { ...manual, source: 'x' }, undefined, 5]) {
    assert.equal(S.setSite(bad), false)
  }
  assert.deepEqual(S.getState().site, manual)
  S.setSite(null)
  relaunch()
  assert.equal(S.getState().site, null)
})

test('corrupt storage falls back field by field', () => {
  for (const junk of ['{', 'null', '[]', '5', '"x"', '{"lat":1}', 42]) {
    Z.disk.clear()
    for (const k of ['nf.settings', 'nf.site', 'nf.demo', 'nf.clouds']) Z.disk.set(k, junk)
    relaunch()
    const s = S.getState()
    assert.equal(s.site, null)
    assert.equal(s.demo, false)
    assert.equal(s.settings.compassRef, 'auto')
  }
  Z.disk.set('nf.settings', '{"red":true,"compassRef":"north","haptics":null,"toString":1}')
  relaunch()
  assert.deepEqual(S.getState().settings, { red: true, haptics: true, weatherConsent: null, compassRef: 'auto', h12: false })
})

test('works when storage or the app object is broken', () => {
  Z.diskFull = true
  S.saveSettings({ red: true })
  assert.equal(S.getState().settings.red, true)
  const keep = globalThis.getApp
  delete globalThis.getApp
  assert.equal(S.getState().settings.red, false)
  assert.equal(S.cached('k', () => 7), 7)
  globalThis.getApp = keep
})

test('callers cannot change shared state by editing what they were given', () => {
  S.getState().settings.red = true
  S.context().settings.red = true
  assert.equal(S.getState().settings.red, false)
})

test('a device zone follows the watch', () => {
  S.setSite({ ...manual, source: 'gps', zone: { kind: 'device', offsetMin: 0 }, fixUtc: 123 })
  assert.equal(S.context().zone.offsetMin, 360)
  Z.offsetMin = -210
  assert.equal(S.context().zone.offsetMin, -210)
  assert.equal(S.getState().site.zone.offsetMin, -210)
  assert.equal(deviceOffsetMin(), -210)
})

test('demo: fixed Dhaka site, clock from midnight, saved site untouched', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1.8e12 })
  S.setSite(manual)
  S.setDemo(true)
  const c = S.context()
  assert.equal(c.demo, true)
  assert.equal(c.site.source, 'demo')
  assert.equal(c.site.name, 'Dhaka')
  assert.equal(c.zone.offsetMin, 360)
  assert.equal(c.nowUtc(), Date.UTC(2027, 5, 14, 18))
  t.mock.timers.tick(61000)
  assert.equal(c.nowUtc(), Date.UTC(2027, 5, 14, 18, 1, 1))
  assert.equal(S.context().nowUtc(), c.nowUtc())
  S.setDemo(false)
  assert.deepEqual(S.context().site, manual)
  assert.equal(S.context().nowUtc(), 1.8e12 + 61000)
})

test('per-run memo: shared, bounded, cleared on site change, demo and clearCache', () => {
  let n = 0
  const get = () => S.cached('a', () => ++n)
  get(); get()
  assert.equal(n, 1)
  S.setSite(manual); get()
  S.setDemo(true); get()
  S.setDemo(false); get()
  S.clearCache(); get()
  assert.equal(n, 5)
  assert.equal(S.cached('nil', () => null), null)
  assert.equal(S.cached('nil', () => 1), null)
  for (let i = 0; i < 500; i++) S.cached('k' + i, () => i)
  assert.ok(Object.keys(getApp()._options.globalData.cache).length <= 60)
  assert.deepEqual(S.getState().site, manual)
})

test('forecasts need consent, match the site, expire, survive relaunch and stay out of the demo', () => {
  const now = Date.now()
  const hours = [{ utc: Math.floor(now / HOUR) * HOUR, cloudPct: null }, { utc: Math.floor(now / HOUR) * HOUR + HOUR, cloudPct: 40 }]
  S.putClouds(manual, hours, now)
  assert.equal(S.getClouds(manual, now), null)
  S.saveSettings({ weatherConsent: true })
  S.putClouds(manual, hours, now)
  relaunch()
  assert.deepEqual(S.getClouds(manual, now).hours, hours)
  assert.equal(S.getClouds(manual, now).fetchedUtc, now)
  assert.ok(!Z.disk.get('nf.clouds').includes('24.12'))
  assert.equal(S.getClouds(manual, now + 6 * HOUR), null)
  assert.equal(S.getClouds(S.PRESETS[2], now), null)
  S.setDemo(true)
  assert.equal(S.getClouds(manual, now), null)
  S.setDemo(false)
  for (let i = 0; i < 6; i++) S.putClouds({ ...S.PRESETS[0], lat: 10 + i }, hours, now)
  assert.equal(JSON.parse(Z.disk.get('nf.clouds')).length, 3)
  S.saveSettings({ weatherConsent: false })
  assert.equal(Z.disk.has('nf.clouds'), false)
  S.saveSettings({ weatherConsent: true })
  assert.equal(S.getClouds({ ...S.PRESETS[0], lat: 15 }, now), null)
})

test('presets are valid sites whose zones match ICU in January and July', () => {
  const tz = { dhaka: 'Asia/Dhaka', 'coxs-bazar': 'Asia/Dhaka', sydney: 'Australia/Sydney' }
  assert.deepEqual(S.PRESETS.map((p) => p.id).sort(), Object.keys(tz).sort())
  for (const p of S.PRESETS) {
    assert.equal(S.setSite(p), true, p.name)
    for (const u of [Date.UTC(2027, 0, 15), Date.UTC(2027, 6, 15)]) {
      const s = new Intl.DateTimeFormat('en-US', { timeZone: tz[p.id], timeZoneName: 'longOffset' }).formatToParts(u).find((x) => x.type === 'timeZoneName').value
      const m = /GMT([+-])(\d\d):(\d\d)/.exec(s)
      assert.equal(offsetMinAt(p.zone, u), (m[1] === '-' ? -1 : 1) * (m[2] * 60 + +m[3]), p.name)
    }
  }
})

test('searched and typed places are remembered: newest first, five at most, no repeats, and can be cleared', () => {
  const place = (i, source = 'city') => ({ id: source + i, name: 'P' + i, lat: i, lon: i, source, zone: { kind: 'fixed', offsetMin: 0 }, fixUtc: null })
  S.clearRecent()
  S.setSite(S.PRESETS[0])
  S.setSite({ ...place(1), id: 'gps', source: 'gps' })
  assert.deepEqual(S.recentSites(), [])
  for (let i = 1; i <= 7; i++) S.setSite(place(i, i % 2 ? 'city' : 'manual'))
  S.setSite(place(5))
  relaunch()
  assert.deepEqual(S.recentSites().map((r) => r.id), ['city5', 'city7', 'manual6', 'manual4', 'city3'])
  S.clearRecent()
  relaunch()
  assert.deepEqual(S.recentSites(), [])
  assert.equal(S.getState().site.id, 'city5')
  Z.disk.set('nf.recent', '[{"id":"x"},7,null]')
  relaunch()
  assert.deepEqual(S.recentSites(), [])
})

test('a place with its own clock changes survives a relaunch', () => {
  const zone = { kind: 'table', offsetMin: 120, moves: [29900000, 180, 30100000, 120] }
  assert.equal(S.setSite({ id: 'c', name: 'C', lat: 1, lon: 1, source: 'city', zone, fixUtc: null }), true)
  relaunch()
  assert.deepEqual(S.getState().site.zone, zone)
})

// ---- weather client ----------------------------------------------------------------------------
const go = (page, site = manual) => new Promise((r) => { fetchClouds(page, site, (err, v) => r({ code: err && err.code, err, v })) })
const never = { request: () => assert.fail('must not contact the phone') }

test('nothing is sent without consent, without a site or in the demo', async () => {
  assert.equal((await go(never)).code, 'no_consent')
  S.saveSettings({ weatherConsent: false })
  assert.equal((await go(never)).code, 'no_consent')
  S.saveSettings({ weatherConsent: true })
  assert.equal((await go(never, null)).code, 'no_site')
  S.setDemo(true)
  assert.equal((await go(never)).code, 'demo')
})

test('a good reply is rounded on the way out, decoded and stored', async () => {
  S.saveSettings({ weatherConsent: true })
  const h0 = Math.floor(Date.now() / HOUR) * HOUR
  const hours = [{ utc: h0, cloudPct: 10 }, { utc: h0 + HOUR, cloudPct: null }]
  let sent
  const r = await go({ request: async (m, o) => { sent = m; assert.ok(o.timeout > 0); return { ok: 1, ...encodeHours(hours) } } })
  assert.deepEqual(sent, { method: 'clouds', params: { lat: 24.1, lon: 90.7 } })
  assert.equal(r.err, null)
  assert.deepEqual(r.v.hours, hours)
  assert.deepEqual(S.getClouds(manual, Date.now()).hours, hours)
})

test('failures: phone gone, odd replies, rate limit backs off, consent withdrawn while waiting', async () => {
  S.saveSettings({ weatherConsent: true })
  assert.equal((await go({ request: async () => { throw new Error('x') } })).code, 'phone_unreachable')
  assert.equal((await go({ request: () => { throw new Error('x') } })).code, 'phone_unreachable')
  assert.equal((await go({})).code, 'phone_unreachable')
  for (const r of [null, 'x', {}, { ok: 1 }, { ok: 0, e: 'weird' }]) assert.equal((await go({ request: async () => r })).code, 'bad_response')
  const w = await go({ request: async () => { S.saveSettings({ weatherConsent: false }); return { ok: 1, b: 5, c: [1] } } })
  assert.equal(w.code, 'no_consent')
  S.saveSettings({ weatherConsent: true })
  const limited = await go({ request: async () => ({ ok: 0, e: 'rate_limited' }) })
  assert.equal(limited.code, 'rate_limited')
  assert.ok(limited.err.message)
  assert.equal((await go(never)).code, 'rate_limited')
})

test('a silent phone times out once, and cancel silences the callback', async (t) => {
  S.saveSettings({ weatherConsent: true })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const got = []
  const silent = { request: () => new Promise(() => {}) }
  fetchClouds(silent, manual, (e) => got.push(e.code))
  fetchClouds(silent, manual, () => got.push('cancelled one')).cancel()
  t.mock.timers.tick(60000)
  assert.deepEqual(got, ['phone_unreachable'])
})

// ---- adapters ----------------------------------------------------------------------------------
test('compass: validates readings, heartbeat, and repeated start/stop leaves nothing behind', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1.8e12 })
  const got = []
  const c = createCompass({ onReading: (r) => got.push(r) })
  assert.equal(c.available, true)
  for (let i = 0; i < 5; i++) { c.start(); c.start(); assert.equal(Z.compass.cbs.length, 1); c.stop(); c.stop(); assert.equal(Z.compass.cbs.length, 0); assert.equal(Z.compass.on, 0) }
  assert.equal(Z.compass.starts, 5)
  t.mock.timers.tick(5000)
  assert.equal(got.length, 0)

  c.start()
  t.mock.timers.tick(500)
  assert.deepEqual(got.pop(), { headingDeg: null, calibrated: true, tMs: 1.8e12 + 5500 }) // no event yet
  Z.compass.emit()
  assert.equal(got.pop().headingDeg, 90)
  for (const [a, want] of [[360, 0], ['INVALID', null], [NaN, null], [-1, null], [361, null], [undefined, null], [12.5, 12.5]]) {
    Z.compass.angle = a; Z.compass.emit()
    assert.equal(got.pop().headingDeg, want)
  }
  t.mock.timers.tick(9000)
  assert.equal(got.at(-1).headingDeg, 12.5) // held still
  t.mock.timers.tick(2000)
  assert.equal(got.at(-1).headingDeg, null) // too long without a change
  Z.compass.ok = false; Z.compass.emit()
  assert.deepEqual([got.at(-1).headingDeg, got.at(-1).calibrated], [null, false])
  c.stop()
  const n = got.length
  Z.compass.emit(); t.mock.timers.tick(5000)
  assert.equal(got.length, n)
})

test('compass: missing or failing hardware', () => {
  Z.noCompass = true
  const c = createCompass({ onReading: assert.fail })
  assert.equal(c.available, false)
  assert.equal(c.start(), false)
  c.stop()
  delete Z.noCompass
  const d = createCompass({ onReading: assert.fail })
  Z.compass.failStart = true
  assert.equal(d.start(), false)
  assert.equal(d.available, false)
  assert.equal(Z.compass.cbs.length, 0)
})

test('checkSensor: only an outright false means the sensor is absent', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const none = () => { const got = []; requestFix({ onFix: assert.fail, onFail: (r) => got.push(r) }); t.mock.timers.tick(1); return got }
  Z.checkSensor = (c) => c !== Z.Compass
  const c = createCompass({ onReading: assert.fail })
  assert.equal(c.available, false)
  assert.equal(c.start(), false)
  t.mock.timers.tick(5000)
  assert.deepEqual(none(), []) // GPS is judged on its own
  Z.checkSensor = (s) => s !== Z.Geolocation
  assert.deepEqual(none(), ['unavailable'])
  assert.equal(createCompass({}).available, true)
  // undefined: calling the missing function throws, as on a system without it
  for (const f of [() => true, () => undefined, () => 0, () => { throw new Error('x') }, undefined]) {
    Z.checkSensor = f
    assert.equal(createCompass({}).available, true)
    assert.deepEqual(none(), [])
  }
})

const fixes = (opts = {}) => { const got = []; const h = requestFix({ onFix: (f) => got.push(f), onFail: (r) => got.push(r), ...opts }); return { got, h } }
const off = () => { assert.equal(Z.gps.on, 0); assert.equal(Z.gps.cbs.length, 0) }

test('location: waits for a plausible fix, reports it once, then releases GPS', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1.8e12 })
  const { got, h } = fixes()
  const g = Z.gps
  const set = (status, lat, lon) => { Object.assign(g, { status, lat, lon }); g.emit() }
  set('V', 23.8, 90.4); set('A', 0, 0); set('A', NaN, 90); set('A', 95, 90); set('A', 23, undefined); set('A', '23', 90)
  assert.deepEqual(got, [])
  set('A', 0, 10)
  assert.deepEqual(got, [{ lat: 0, lon: 10, utc: 1.8e12 }])
  off(); g.emit(); h.cancel(); h.cancel()
  t.mock.timers.tick(120000)
  assert.equal(got.length, 1)
})

test('location: an unsigned western or southern fix is corrected by its direction letter', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const as = (lat, lon, ns, ew) => {
    const { got } = fixes()
    Object.assign(Z.gps, { status: 'A' })
    Z.gps.getLatitude = (o) => (o.format === 'DMS' ? { direction: ns, degrees: 1 } : lat)
    Z.gps.getLongitude = (o) => (o.format === 'DMS' ? { direction: ew, degrees: 1 } : lon)
    Z.gps.emit()
    off()
    return [got[0].lat, got[0].lon]
  }
  assert.deepEqual(as(34.05, 118.25, 'N', 'W'), [34.05, -118.25])
  assert.deepEqual(as(34.05, -118.25, 'N', 'W'), [34.05, -118.25])
  assert.deepEqual(as(33.87, 151.21, 'S', 'E'), [-33.87, 151.21])
  assert.deepEqual(as(23.81, 90.41, 'N', 'E'), [23.81, 90.41])
  assert.deepEqual(as(23.81, 90.41, undefined, undefined), [23.81, 90.41])
})

test('location: timeout, cancel, no hardware, denied, start failure, fix during start', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1.8e12 })
  let r = fixes()
  t.mock.timers.tick(59999)
  assert.deepEqual(r.got, [])
  t.mock.timers.tick(1)
  assert.deepEqual(r.got, ['timeout']); off()
  r = fixes(); r.h.cancel(); off()
  t.mock.timers.tick(120000)
  assert.deepEqual(r.got, [])
  Z.gpsEnabled = false
  r = fixes(); assert.deepEqual(r.got, []); t.mock.timers.tick(1); assert.deepEqual(r.got, ['denied']); assert.equal(Z.gps.starts, 0)
  delete Z.gpsEnabled
  Z.gpsInit = { failStart: true }
  r = fixes(); t.mock.timers.tick(1); assert.deepEqual(r.got, ['unavailable']); off()
  t.mock.timers.tick(120000); assert.equal(r.got.length, 1)
  Z.gpsInit = { status: 'A', lat: 1, lon: 2, duringStart() { this.emit() } }
  r = fixes(); assert.equal(r.got[0].lat, 1); off()
  delete Z.gpsInit
  Z.noGps = true
  r = fixes(); t.mock.timers.tick(1); assert.deepEqual(r.got, ['unavailable'])
  r = fixes(); r.h.cancel(); t.mock.timers.tick(1); assert.deepEqual(r.got, [])
})

test('crown: clockwise is forward, small turns add up, one listener', () => {
  const got = []
  onCrown((s) => got.push(s))
  Z.crown(1, -10); assert.deepEqual(got, [])
  Z.crown(1, -10); assert.deepEqual(got, [1])
  Z.crown(1, 15); assert.deepEqual(got, [1, -1])
  Z.crown(2, 90); Z.crown(1, NaN); assert.equal(got.length, 2)
  Z.crown(1, -100000); assert.equal(got.length, 8)
  const old = Z.crown
  offCrown(); offCrown()
  assert.equal(Z.crown, null)
  old(1, 90)
  assert.equal(got.length, 8)
})

test('haptics and screen', () => {
  stopHaptics(); releaseAwake()
  assert.deepEqual(Z.log, [])
  pulse(); stopHaptics()
  assert.deepEqual(Z.log.splice(0), [['vibstop'], ['vib', 24], ['vibstop']])
  keepAwake(5); releaseAwake(); releaseAwake()
  assert.deepEqual(Z.log, [['setPageBrightTime', { brightTime: 1000 }], ['pauseDropWristScreenOff', { duration: 1000 }], ['resetPageBrightTime'], ['resetDropWristScreenOff']])
})
