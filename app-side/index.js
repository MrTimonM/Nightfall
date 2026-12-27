import { BaseSideService } from '@zeppos/zml/base-side'
import { parseForecast, encodeHours, roundedCoords } from '../lib/logic/weather.js'

// Phone side. One job: fetch hourly cloud cover for a coarse position and return it compactly.
// Nothing is stored or logged here, and coordinates never appear in an error.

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

// -> { ok:1, b, c } or { ok:0, e: 'rate_limited' | 'bad_response' | 'timeout' | 'offline' | 'bad_request' }
async function clouds(params) {
  const at = roundedCoords(params)
  if (!at) return { ok: 0, e: 'bad_request' }
  let res
  try {
    res = await withTimeout(Promise.resolve(fetch({
      url: 'https://api.open-meteo.com/v1/forecast?latitude=' + at.lat + '&longitude=' + at.lon +
        '&hourly=cloud_cover&timeformat=unixtime&timezone=GMT&forecast_days=8',
      method: 'GET',
      headers: { Accept: 'application/json' },
    })), FETCH_MS)
  } catch (e) {
    return { ok: 0, e: e && e.message === 'timeout' ? 'timeout' : 'offline' }
  }
  const status = res && res.status
  if (status === 429) return { ok: 0, e: 'rate_limited' }
  if (!res || (status !== undefined && status !== 200)) return { ok: 0, e: 'bad_response' }
  const packed = encodeHours(parseForecast(res.body))
  // A forecast with no known value is of no use; say so instead of sending a row of unknowns.
  if (!packed || packed.c.every((v) => v === null)) return { ok: 0, e: 'bad_response' }
  return { ok: 1, b: packed.b, c: packed.c }
}

AppSideService(
  BaseSideService({
    onInit() {},
    onRequest(req, res) {
      if (!req || req.method !== 'clouds') {
        res(null, { ok: 0, e: 'bad_request' })
        return
      }
      clouds(req.params).then(
        (r) => res(null, r),
        () => res(null, { ok: 0, e: 'bad_response' }),
      )
    },
    onRun() {},
    onDestroy() {},
  }),
)
