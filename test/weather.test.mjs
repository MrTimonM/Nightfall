import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { parseForecast, isFresh, cloudKey, roundedCoords, encodeHours, decodeHours } from '../lib/logic/weather.js'

const HOUR = 3600000
const T0 = Date.UTC(2027, 5, 14)
const reply = (n = 192, at = (i) => i % 101) => ({
  hourly: { time: Array.from({ length: n }, (_, i) => T0 / 1000 + i * 3600), cloud_cover: Array.from({ length: n }, (_, i) => at(i)) },
})

test('parses objects and JSON text; unknown cloud stays null, never zero', () => {
  const h = parseForecast(reply(4, (i) => [0, null, 55, 140][i]))
  assert.deepEqual(h, [0, null, 55, null].map((cloudPct, i) => ({ utc: T0 + i * HOUR, cloudPct })))
  assert.equal(parseForecast(JSON.stringify(reply())).length, 192)
  const short = reply(3)
  short.hourly.cloud_cover.length = 1
  assert.deepEqual(parseForecast(short).map((x) => x.cloudPct), [0, null, null])
})

test('unusable replies give an empty list', () => {
  for (const j of [null, undefined, '', '{', '<html>', {}, [], { error: true, reason: 'x' }, { hourly: {} }, { hourly: { time: 'a', cloud_cover: [] } }]) {
    assert.deepEqual(parseForecast(j), [])
  }
  const odd = reply(5)
  odd.hourly.time = [T0 / 1000, 'x', T0 / 1000, T0 / 1000 + 90, T0 / 1000 + 3600]
  assert.deepEqual(parseForecast(odd).map((x) => x.utc), [T0, T0 + HOUR])
})

test('compact form round trips and stays small', () => {
  const h = parseForecast(reply(192, (i) => (i % 7 ? i % 101 : null)))
  const p = encodeHours(h)
  assert.deepEqual(decodeHours(JSON.parse(JSON.stringify(p))), h)
  assert.ok(JSON.stringify(p).length < 800)
  const gap = [h[0], h[3]]
  assert.deepEqual(decodeHours(encodeHours(gap)).map((x) => x.cloudPct), [null, null, null, 3])
  assert.equal(encodeHours([]), null)
  for (const o of [null, {}, { b: 1.5, c: [1] }, { b: 5, c: 'x' }, { b: NaN, c: [] }]) assert.deepEqual(decodeHours(o), [])
  assert.deepEqual(decodeHours({ b: 1, c: ['5', -1, 101, 7] }).map((x) => x.cloudPct), [null, null, null, 7])
})

test('coordinates are rounded to 0.1 degree', () => {
  assert.deepEqual(roundedCoords({ lat: 23.8103, lon: 90.4125 }), { lat: 23.8, lon: 90.4 })
  assert.equal(cloudKey({ lat: -0.01, lon: -0.02 }), '0.0,0.0')
  assert.equal(cloudKey({ lat: 1, lon: 179.99 }), cloudKey({ lat: 1, lon: -180 }))
  assert.equal(cloudKey({ lat: 91, lon: 0 }), '')
  assert.equal(cloudKey(null), '')
})

test('freshness: six hours, same site, not from the future', () => {
  const s = { lat: 23.8103, lon: 90.4125 }
  const e = { key: cloudKey(s), hours: [{ utc: T0, cloudPct: 1 }], fetchedUtc: T0 }
  assert.equal(isFresh(e, T0 + 6 * HOUR - 1, s), true)
  assert.equal(isFresh(e, T0 + 6 * HOUR, s), false)
  assert.equal(isFresh(e, T0 - HOUR, s), false)
  assert.equal(isFresh(e, T0, { lat: 24.2, lon: 90.4 }), false)
  assert.equal(isFresh({ ...e, hours: [] }, T0, s), false)
  assert.equal(isFresh(null, T0, s), false)
})

// --- phone side ---------------------------------------------------------------------------------
registerHooks({
  resolve: (s, c, n) => (s === '@zeppos/zml/base-side' ? { url: 'mock:side', shortCircuit: true } : n(s, c)),
  load: (u, c, n) => (u === 'mock:side' ? { format: 'module', source: 'export const BaseSideService = (o) => o', shortCircuit: true } : n(u, c)),
})
let side
globalThis.AppSideService = (o) => { side = o }
await import('../app-side/index.js')
const ask = (req, f) => new Promise((resolve, reject) => {
  globalThis.fetch = f
  side.onRequest(req, (err, r) => (err ? reject(err) : resolve(r)))
})
const req = { method: 'clouds', params: { lat: 23.8103, lon: 90.4125 } }

test('side service sends only rounded coordinates and answers compactly', async () => {
  let sent
  const r = await ask(req, async (o) => { sent = o; return { status: 200, body: JSON.stringify(reply()) } })
  assert.equal(sent.url, 'https://api.open-meteo.com/v1/forecast?latitude=23.8&longitude=90.4&hourly=cloud_cover&timeformat=unixtime&timezone=GMT&forecast_days=8')
  assert.equal(r.ok, 1)
  assert.equal(decodeHours(r).length, 192)
  assert.equal((await ask(req, async () => ({ status: 200, body: reply(3) }))).c.length, 3)
})

test('side service names each failure', async () => {
  const e = async (f, q = req) => (await ask(q, f)).e
  assert.equal(await e(async () => ({ status: 429, body: '' })), 'rate_limited')
  assert.equal(await e(async () => ({ status: 500, body: '' })), 'bad_response')
  assert.equal(await e(async () => ({ status: 200, body: 'not json' })), 'bad_response')
  assert.equal(await e(async () => ({ status: 200, body: reply(5, () => null) })), 'bad_response')
  assert.equal(await e(async () => { throw new Error('net') }), 'offline')
  assert.equal(await e(async () => assert.fail('must not fetch'), { method: 'clouds', params: { lat: 200, lon: 0 } }), 'bad_request')
  assert.equal(await e(async () => assert.fail('must not fetch'), { method: 'other' }), 'bad_request')
})

test('side service gives up on a hung request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const p = ask(req, () => new Promise(() => {}))
  t.mock.timers.tick(15000)
  assert.equal((await p).e, 'timeout')
})
