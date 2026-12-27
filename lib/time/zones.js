// Time zones without Intl. Pure. UTC milliseconds in, offsets in minutes (east positive).
//
// Zone = { kind:'device', offsetMin } | { kind:'fixed', offsetMin }
//      | { kind:'rule', stdMin, rule:'EU'|'US'|'AU'|'NZ'|'CL', abbr? }
//      | { kind:'table', offsetMin, moves:[change in UTC minutes, new offset, ...] } for places with their own rules
// Rules follow the current law of each region (tz database, "max" rules) and add 60 min in summer.
// They are applied to every year, so dates before the current law took effect can be off by an hour.

const MIN = 60000
const HOUR = 3600000
const DAY = 86400000
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(n) {
  return n < 10 ? '0' + n : '' + n
}

// UTC midnight of the first Sunday on or after y-mo-d.
function sundayFrom(y, mo, d) {
  const t = Date.UTC(y, mo - 1, d)
  return t + ((7 - new Date(t).getUTCDay()) % 7) * DAY
}

// Each rule gives the UTC instants at which summer time starts and ends in year y.
// `std` is the standard offset in milliseconds; "2:00 standard" is midnight + 2 h - std.
const RULES = {
  EU: (y) => [sundayFrom(y, 3, 25) + HOUR, sundayFrom(y, 10, 25) + HOUR],
  US: (y, std) => [sundayFrom(y, 3, 8) + 2 * HOUR - std, sundayFrom(y, 11, 1) + HOUR - std],
  AU: (y, std) => [sundayFrom(y, 10, 1) + 2 * HOUR - std, sundayFrom(y, 4, 1) + 2 * HOUR - std],
  NZ: (y, std) => [sundayFrom(y, 9, 24) + 2 * HOUR - std, sundayFrom(y, 4, 1) + 2 * HOUR - std],
  CL: (y) => [sundayFrom(y, 9, 2) + 4 * HOUR, sundayFrom(y, 4, 2) + 3 * HOUR],
}

function finite(v) {
  return typeof v === 'number' && isFinite(v)
}

export function isValidZone(zone) {
  if (!zone || typeof zone !== 'object') return false
  if (zone.kind === 'device' || zone.kind === 'fixed') {
    return finite(zone.offsetMin) && Math.abs(zone.offsetMin) <= 14 * 60
  }
  if (zone.kind === 'rule') {
    return finite(zone.stdMin) && Math.abs(zone.stdMin) <= 13 * 60 &&
      Object.prototype.hasOwnProperty.call(RULES, zone.rule)
  }
  if (zone.kind === 'table') {
    const m = zone.moves
    if (!finite(zone.offsetMin) || Math.abs(zone.offsetMin) > 14 * 60) return false
    if (!Array.isArray(m) || m.length % 2 || m.length > 80) return false
    for (let i = 0; i < m.length; i += 2) {
      if (!finite(m[i]) || !finite(m[i + 1]) || Math.abs(m[i + 1]) > 14 * 60 || (i && m[i] <= m[i - 2])) return false
    }
    return true
  }
  return false
}

// Minutes to add to UTC to get local time at that instant. An unusable zone reads as UTC.
export function offsetMinAt(zone, utcMs) {
  if (!isValidZone(zone)) return 0
  if (zone.kind === 'table') {
    let o = zone.offsetMin
    for (let i = 0; i < zone.moves.length && utcMs >= zone.moves[i] * MIN; i += 2) o = zone.moves[i + 1]
    return o
  }
  if (zone.kind !== 'rule') return zone.offsetMin
  if (!finite(utcMs)) return zone.stdMin
  const std = zone.stdMin * MIN
  const y = new Date(utcMs + std).getUTCFullYear()
  const se = RULES[zone.rule](y, std)
  const on = se[0] < se[1]
    ? utcMs >= se[0] && utcMs < se[1] // northern summer
    : utcMs >= se[0] || utcMs < se[1] // southern summer spans the new year
  return zone.stdMin + (on ? 60 : 0)
}

export function localParts(utcMs, zone) {
  const d = new Date(utcMs + offsetMinAt(zone, utcMs) * MIN)
  const y = d.getUTCFullYear()
  const mo = d.getUTCMonth() + 1
  const day = d.getUTCDate()
  return {
    y, mo, d: day,
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(),
    dow: d.getUTCDay(),
    key: y + '-' + pad(mo) + '-' + pad(day),
  }
}

// Wall clock to UTC. mo is 1-12; day/hour/minute may overflow (d + 1 is fine).
// A repeated time (autumn) returns its first occurrence. A skipped time (spring) moves
// forward by the length of the gap, so 02:30 becomes 03:30.
export function localToUtc(y, mo, d, h, mi, zone) {
  const wall = Date.UTC(y, mo - 1, d, h || 0, mi || 0)
  if (!isValidZone(zone)) return wall
  if (zone.kind === 'table') {
    const before = offsetMinAt(zone, wall - DAY)
    const after = offsetMinAt(zone, wall + DAY)
    const late = wall - after * MIN
    const early = wall - before * MIN
    return offsetMinAt(zone, early) !== before && offsetMinAt(zone, late) === after ? late : early
  }
  if (zone.kind !== 'rule') return wall - zone.offsetMin * MIN
  const summer = wall - (zone.stdMin + 60) * MIN
  if (offsetMinAt(zone, summer) === zone.stdMin + 60) return summer
  return wall - zone.stdMin * MIN
}

export function fmtTime(utcMs, zone, h12) {
  if (!finite(utcMs)) return '--:--'
  const p = localParts(utcMs, zone)
  if (!h12) return pad(p.h) + ':' + pad(p.mi)
  return (p.h % 12 || 12) + ':' + pad(p.mi) + (p.h < 12 ? ' AM' : ' PM')
}

export function fmtDate(utcMs, zone) {
  if (!finite(utcMs)) return '--'
  const p = localParts(utcMs, zone)
  return DOW[p.dow] + ' ' + p.d + ' ' + MON[p.mo - 1]
}

export function zoneLabel(zone, utcMs) {
  const o = offsetMinAt(zone, utcMs)
  if (!o) return 'UTC'
  const a = Math.abs(o)
  const m = a % 60
  return 'UTC' + (o < 0 ? '-' : '+') + Math.floor(a / 60) + (m ? ':' + pad(m) : '')
}
