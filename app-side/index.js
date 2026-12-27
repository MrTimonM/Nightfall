import { BaseSideService } from '@zeppos/zml/base-side'
import { parseForecast, encodeHours, roundedCoords } from '../lib/logic/weather.js'
import { parsePlaces } from '../lib/logic/places.js'
import { TIMEZONES } from '../lib/data/timezones.js'

// Phone side. Two jobs: hourly cloud cover for a coarse position, and a city search for typed text.
// Nothing is stored or logged here, and neither coordinates nor the typed text appear in an error.

const FETCH_MS = 15000

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms)
    p.then(
      (v) => {
        clearTimeout(id)
        resolve(v)
      },
      (e) => {
        clearTimeout(id)
        reject(e)
      },
    )
  })
}

// -> { body } or { e: 'rate_limited' | 'bad_response' | 'timeout' | 'offline' }
async function get(url) {
  let res
  try {
    res = await withTimeout(Promise.resolve(fetch({ url, method: 'GET', headers: { Accept: 'application/json' } })), FETCH_MS)
  } catch (e) {
    return { e: e && e.message === 'timeout' ? 'timeout' : 'offline' }
  }
  const status = res && res.status
  if (status === 429) return { e: 'rate_limited' }
  if (!res || (status !== undefined && status !== 200)) return { e: 'bad_response' }
  return { body: res.body }
}

// -> { ok:1, p: [{ id, name, region, lat, lon, zone }] } or { ok:0, e }
async function places(params) {
  const q = params && typeof params.q === 'string' ? params.q.trim().slice(0, 60) : ''
  if (q.length < 2) return { ok: 0, e: 'bad_request' }
  const r = await get('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=8&language=en&format=json')
  if (r.e) return { ok: 0, e: r.e }
  const p = parsePlaces(r.body, TIMEZONES)
  return p ? { ok: 1, p } : { ok: 0, e: 'bad_response' }
}

// -> { ok:1, b, c } or { ok:0, e } with the errors above or 'bad_request'
async function clouds(params) {
  const at = roundedCoords(params)
  if (!at) return { ok: 0, e: 'bad_request' }
  const r = await get('https://api.open-meteo.com/v1/forecast?latitude=' + at.lat + '&longitude=' + at.lon +
    '&hourly=cloud_cover&timeformat=unixtime&timezone=GMT&forecast_days=8')
  if (r.e) return { ok: 0, e: r.e }
  const packed = encodeHours(parseForecast(r.body))
  // A forecast with no known value is of no use; say so instead of sending a row of unknowns.
  if (!packed || packed.c.every((v) => v === null)) return { ok: 0, e: 'bad_response' }
  return { ok: 1, b: packed.b, c: packed.c }
}

AppSideService(
  BaseSideService({
    onInit() {},
    onRequest(req, res) {
      const job = req && (req.method === 'clouds' ? clouds : req.method === 'places' ? places : null)
      if (!job) {
        res(null, { ok: 0, e: 'bad_request' })
        return
      }
      job(req.params).then(
        (r) => res(null, r),
        () => res(null, { ok: 0, e: 'bad_response' }),
      )
    },
    onRun() {},
    onDestroy() {},
  }),
)
