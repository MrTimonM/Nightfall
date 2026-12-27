// Typed coordinates, city search replies and time zones of searched places. Pure.

const MAX_PLACES = 8

function num(v, max) {
  return typeof v === 'number' && isFinite(v) && Math.abs(v) <= max
}

const round4 = (v) => Math.round(v * 10000) / 10000 + 0 // + 0 turns -0 into 0

/**
 * '23.81, 90.41', '-33.87 151.21', '33.87S 151.21E' or '23,81 90,41' -> { lat, lon }, else null.
 * Latitude comes first unless the letters say otherwise.
 */
export function parseCoords(text) {
  let s = String(text === undefined || text === null ? '' : text).toUpperCase().replace(/[°º]/g, ' ').replace(/[−–]/g, '-').trim()
  // Decimal commas are only recognised when a space separates the two numbers.
  const c = /^(-?\d+),(\d+)\s*([NSEW]?)[\s;]+(-?\d+),(\d+)\s*([NSEW]?)$/.exec(s)
  if (c) s = c[1] + '.' + c[2] + c[3] + ' ' + c[4] + '.' + c[5] + c[6]
  const m = /^([+-]?\d+(?:\.\d*)?)\s*([NSEW]?)\s*[,;\s]\s*([+-]?\d+(?:\.\d*)?)\s*([NSEW]?)$/.exec(s) ||
    /^([+-]?\d+(?:\.\d*)?)\s*([NSEW])\s*([+-]?\d+(?:\.\d*)?)\s*([NSEW])$/.exec(s)
  if (!m) return null
  const part = (v, side) => {
    const n = parseFloat(v)
    return side === 'S' || side === 'W' ? -Math.abs(n) : n
  }
  let a = { v: part(m[1], m[2]), side: m[2] }
  let b = { v: part(m[3], m[4]), side: m[4] }
  const isLon = (p) => p.side === 'E' || p.side === 'W'
  const isLat = (p) => p.side === 'N' || p.side === 'S'
  if ((isLon(a) && isLon(b)) || (isLat(a) && isLat(b))) return null
  if (isLon(a) || isLat(b)) {
    const t = a
    a = b
    b = t
  }
  if (!num(a.v, 90) || !num(b.v, 180)) return null
  return { lat: round4(a.v), lon: round4(b.v) }
}

/** Digits and signs only: the user meant coordinates, even if they are not usable. */
export function looksNumeric(text) {
  return /\d/.test(text) && /^[\d\s.,;°+\-−–NSEWnsew]*$/.test(text)
}

/** The watch's own offset, unless the place is clearly in another part of the world. */
export function guessOffset(lon, deviceMin) {
  const solar = Math.round(lon / 15) * 60
  return Math.abs(deviceMin - lon * 4) <= 150 ? deviceMin : solar
}

/** One entry of lib/data/timezones.js as a zone object. */
export function zoneFromCode(code) {
  if (code.charAt(0) === 'T') {
    const n = code.slice(1).split(',').map(Number)
    return { kind: 'table', offsetMin: n[0], moves: n.slice(1) }
  }
  const m = /^([A-Z]{2})(-?\d+)$/.exec(code)
  return m ? { kind: 'rule', stdMin: +m[2], rule: m[1] } : { kind: 'fixed', offsetMin: +code }
}

/** Zone for an IANA name, or null. `table` is TIMEZONES. */
export function zoneByName(name, table) {
  if (typeof name !== 'string' || !name) return null
  for (const code in table) {
    if ((' ' + table[code] + ' ').indexOf(' ' + name + ' ') >= 0) return zoneFromCode(code)
  }
  return null
}

const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Open-Meteo geocoding reply -> [{ id, name, region, lat, lon, zone }]. zone is null when unknown. */
export function parsePlaces(json, table) {
  let j = json
  if (typeof j === 'string') {
    try {
      j = JSON.parse(j)
    } catch (e) {
      return null
    }
  }
  if (!j || typeof j !== 'object' || j.error) return null
  const out = []
  const list = Array.isArray(j.results) ? j.results : []
  for (let i = 0; i < list.length && out.length < MAX_PLACES; i++) {
    const r = list[i]
    const name = text(r && r.name, 24)
    if (!name || !num(r.latitude, 90) || !num(r.longitude, 180)) continue
    const area = text(r.admin1, 24)
    const country = text(r.country, 24)
    const region = (area && area !== name && area !== country ? [area, country] : [country]).filter((v) => v).join(', ')
    out.push({
      id: 'city-' + (r.id || out.length), name, region,
      lat: round4(r.latitude), lon: round4(r.longitude), zone: zoneByName(r.timezone, table),
    })
  }
  return out
}
