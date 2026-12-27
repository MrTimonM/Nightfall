// Cloud forecast parsing, compact encoding and freshness. Pure.
// CloudHour = { utc (ms, start of hour), cloudPct: 0..100 | null }. Null means unknown, never clear.
// Source: Open-Meteo (https://open-meteo.com), data under CC BY 4.0.

const HOUR = 3600000
const MAX_AGE_MS = 6 * HOUR
const MAX_HOURS = 240
// Tolerate a small clock correction, but treat a forecast from the future as unusable.
const FUTURE_MS = 5 * 60000

function num(v) {
  return typeof v === 'number' && isFinite(v)
}

function pct(v) {
  return num(v) && v >= 0 && v <= 100 ? Math.round(v) : null
}

// Site rounded to 0.1 deg (about 11 km). This is all that ever leaves the watch.
export function roundedCoords(site) {
  if (!site || !num(site.lat) || !num(site.lon) || Math.abs(site.lat) > 90 || Math.abs(site.lon) > 180) return null
  const r = (v) => Math.round(v * 10) / 10 + 0 // + 0 turns -0 into 0
  const lon = r(site.lon)
  return { lat: r(site.lat), lon: lon === 180 ? -180 : lon }
}

export function cloudKey(site) {
  const c = roundedCoords(site)
  return c ? c.lat.toFixed(1) + ',' + c.lon.toFixed(1) : ''
}

// entry = { key, hours, fetchedUtc }
export function isFresh(entry, nowUtc, site) {
  if (!entry || !num(entry.fetchedUtc) || !num(nowUtc) || !entry.hours || !entry.hours.length) return false
  const age = nowUtc - entry.fetchedUtc
  return entry.key !== '' && entry.key === cloudKey(site) && age < MAX_AGE_MS && age >= -FUTURE_MS
}

// Open-Meteo reply (object or JSON text, hourly.time in unix seconds) -> CloudHour[].
// Anything unusable gives an empty list.
export function parseForecast(json) {
  let j = json
  if (typeof j === 'string') {
    try {
      j = JSON.parse(j)
    } catch (e) {
      return []
    }
  }
  const h = j && j.hourly
  if (!h || !Array.isArray(h.time) || !Array.isArray(h.cloud_cover)) return []
  const out = []
  let prev = -Infinity
  for (let i = 0; i < h.time.length && out.length < MAX_HOURS; i++) {
    const utc = num(h.time[i]) ? h.time[i] * 1000 : NaN
    if (!(utc > prev) || utc % HOUR !== 0) continue
    prev = utc
    out.push({ utc, cloudPct: pct(h.cloud_cover[i]) })
  }
  return out
}

// Compact form for Bluetooth and storage: b = first hour (hours since 1970), c = one value per hour.
export function encodeHours(hours) {
  if (!hours || !hours.length) return null
  const b = Math.floor(hours[0].utc / HOUR)
  const c = []
  for (let i = 0; i < hours.length; i++) {
    const at = Math.floor(hours[i].utc / HOUR) - b
    if (at < c.length || at >= MAX_HOURS) continue
    while (c.length < at) c.push(null)
    c.push(pct(hours[i].cloudPct))
  }
  return { b, c }
}

export function decodeHours(o) {
  if (!o || !num(o.b) || o.b < 0 || o.b % 1 !== 0 || !Array.isArray(o.c)) return []
  return o.c.slice(0, MAX_HOURS).map((v, i) => ({ utc: (o.b + i) * HOUR, cloudPct: pct(v) }))
}
