// Low-precision Sun and Moon, precession and sidereal time.
// Internal building blocks for index.js and night.js. Pure: no device APIs.
//
// Time argument `d` = days since J2000.0 (2000-01-01 12:00), counted in UTC.
// UT1 is taken equal to UTC; TT = UTC + 69.184 s (the value since 2017).
// Vectors are equatorial, mean equator and equinox OF DATE, unless a comment says J2000.

export const D2R = Math.PI / 180
export const R2D = 180 / Math.PI
export const DAY_MS = 86400000
export const SIDEREAL_DEG_PER_DAY = 360.98564736629

const J2000_MS = 946728000000 // Date.UTC(2000, 0, 1, 12)
const TT_MINUS_UTC_DAYS = 69.184 / 86400
const EARTH_RADIUS_KM = 6378.137
const AU_IN_EARTH_RADII = 149597870.7 / EARTH_RADIUS_KM
const FLATTENING = 1 / 298.257223563

export function daysJ2000(utcMs) {
  return (utcMs - J2000_MS) / DAY_MS
}

// Greenwich mean sidereal time in degrees, not wrapped (IAU 1982).
export function gmstDeg(d) {
  const T = d / 36525
  return 280.46061837 + SIDEREAL_DEG_PER_DAY * d + 0.000387933 * T * T
}

function eclToEqu(x, y, z, T) {
  const eps = (23.439291 - 0.0130042 * T) * D2R
  const c = Math.cos(eps)
  const s = Math.sin(eps)
  return [x, y * c - z * s, y * s + z * c]
}

// Meeus, Astronomical Algorithms ch. 25 (low accuracy), with constant aberration.
function sunEcliptic(T) {
  const L0 = 280.46646 + 36000.76983 * T
  const M = (357.52911 + 35999.05029 * T) * D2R
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)
  const e = 0.016708634 - 0.000042037 * T
  return { lonDeg: L0 + C - 0.00569, distAu: (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(M + C * D2R)) }
}

// Unit vector to the Sun.
export function sunVec(d) {
  const T = (d + TT_MINUS_UTC_DAYS) / 36525
  const lon = sunEcliptic(T).lonDeg * D2R
  return eclToEqu(Math.cos(lon), Math.sin(lon), 0, T)
}

// Meeus ch. 47, largest terms. Each row: D, M, M', F, longitude (1e-6 deg, sine), distance (m, cosine).
const MOON_LR = [
  0, 0, 1, 0, 6288774, -20905355,
  2, 0, -1, 0, 1274027, -3699111,
  2, 0, 0, 0, 658314, -2955968,
  0, 0, 2, 0, 213618, -569925,
  0, 1, 0, 0, -185116, 48888,
  0, 0, 0, 2, -114332, -3149,
  2, 0, -2, 0, 58793, 246158,
  2, -1, -1, 0, 57066, -152138,
  2, 0, 1, 0, 53322, -170733,
  2, -1, 0, 0, 45758, -204586,
  0, 1, -1, 0, -40923, -129620,
  1, 0, 0, 0, -34720, 108743,
  0, 1, 1, 0, -30383, 104755,
  2, 0, 0, -2, 15327, 10321,
  0, 0, 1, 2, -12528, 0,
  0, 0, 1, -2, 10980, 79661,
  4, 0, -1, 0, 10675, -34782,
  0, 0, 3, 0, 10034, -23210,
  4, 0, -2, 0, 8548, -21636,
  2, 1, -1, 0, -7888, 24208,
  2, 1, 0, 0, -6766, 30824,
  1, 0, -1, 0, -5163, -8379,
  1, 1, 0, 0, 4987, -16675
]
// Each row: D, M, M', F, latitude (1e-6 deg, sine).
const MOON_B = [
  0, 0, 0, 1, 5128122,
  0, 0, 1, 1, 280602,
  0, 0, 1, -1, 277693,
  2, 0, 0, -1, 173237,
  2, 0, -1, 1, 55413,
  2, 0, -1, -1, 46271,
  2, 0, 0, 1, 32573,
  0, 0, 2, 1, 17198,
  2, 0, 1, -1, 9266,
  0, 0, 2, -1, 8822,
  2, -1, 0, -1, 8216,
  2, 0, -2, -1, 4324,
  2, 0, 1, 1, 4200
]

function moonEcliptic(T) {
  const L = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T
  const D = (297.8501921 + 445267.1114034 * T - 0.0018819 * T * T) * D2R
  const M = (357.5291092 + 35999.0502909 * T) * D2R
  const Mp = (134.9633964 + 477198.8675055 * T + 0.0087414 * T * T) * D2R
  const F = (93.272095 + 483202.0175233 * T - 0.0036539 * T * T) * D2R
  let l = 0
  let r = 0
  let b = 0
  for (let i = 0; i < MOON_LR.length; i += 6) {
    const a = MOON_LR[i] * D + MOON_LR[i + 1] * M + MOON_LR[i + 2] * Mp + MOON_LR[i + 3] * F
    l += MOON_LR[i + 4] * Math.sin(a)
    r += MOON_LR[i + 5] * Math.cos(a)
  }
  for (let i = 0; i < MOON_B.length; i += 5) {
    b += MOON_B[i + 4] * Math.sin(MOON_B[i] * D + MOON_B[i + 1] * M + MOON_B[i + 2] * Mp + MOON_B[i + 3] * F)
  }
  return { lonDeg: L + l * 1e-6, latDeg: b * 1e-6, distEr: (385000.56 + r * 1e-3) / EARTH_RADIUS_KM }
}

// Geocentric Moon vector, length in Earth equatorial radii.
export function moonVec(d) {
  const T = (d + TT_MINUS_UTC_DAYS) / 36525
  const m = moonEcliptic(T)
  const lon = m.lonDeg * D2R
  const lat = m.latDeg * D2R
  const rc = m.distEr * Math.cos(lat)
  return eclToEqu(rc * Math.cos(lon), rc * Math.sin(lon), m.distEr * Math.sin(lat), T)
}

// Geocentric phase. phaseDeg: 0 new, 90 first quarter, 180 full, 270 last quarter.
export function moonPhase(d) {
  const T = (d + TT_MINUS_UTC_DAYS) / 36525
  const m = moonEcliptic(T)
  const s = sunEcliptic(T)
  const diff = m.lonDeg - s.lonDeg
  const phaseDeg = diff - 360 * Math.floor(diff / 360)
  const cosPsi = Math.cos(m.latDeg * D2R) * Math.cos(phaseDeg * D2R)
  const sinPsi = Math.sqrt(Math.max(0, 1 - cosPsi * cosPsi))
  const R = s.distAu * AU_IN_EARTH_RADII
  const i = Math.atan2(R * sinPsi, m.distEr - R * cosPsi)
  return { phaseDeg, illum: (1 + Math.cos(i)) / 2, waxing: phaseDeg < 180, phaseName: phaseName(phaseDeg) }
}

// The four principal names cover +-6.1 deg of elongation, about half a day either side.
function phaseName(p) {
  const near = 6.1
  if (p < near || p > 360 - near) return 'New Moon'
  if (p < 90 - near) return 'Waxing crescent'
  if (p <= 90 + near) return 'First quarter'
  if (p < 180 - near) return 'Waxing gibbous'
  if (p <= 180 + near) return 'Full Moon'
  if (p < 270 - near) return 'Waning gibbous'
  if (p <= 270 + near) return 'Last quarter'
  return 'Waning crescent'
}

// Precession J2000 -> mean equator of date, IAU 1976 angles, row-major 3x3.
// Evaluated at the middle of a one-day bucket (noon to noon UTC) and reused inside it (drift < 0.1 arcsec).
let precKey = null
let precM = null
export function precession(d) {
  const key = Math.floor(d)
  if (key === precKey) return precM
  const T = (key + 0.5) / 36525
  const as = D2R / 3600
  const zeta = (2306.2181 + (0.30188 + 0.017998 * T) * T) * T * as
  const z = (2306.2181 + (1.09468 + 0.018203 * T) * T) * T * as
  const th = (2004.3109 - (0.42665 + 0.041833 * T) * T) * T * as
  const ca = Math.cos(zeta)
  const sa = Math.sin(zeta)
  const cz = Math.cos(z)
  const sz = Math.sin(z)
  const ct = Math.cos(th)
  const st = Math.sin(th)
  precM = [
    ca * ct * cz - sa * sz, -sa * ct * cz - ca * sz, -st * cz,
    ca * ct * sz + sa * cz, -sa * ct * sz + ca * cz, -st * sz,
    ca * st, -sa * st, ct
  ]
  precKey = key
  return precM
}

export function mulMV(m, x, y, z) {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z
  ]
}

// Observer constants. The Moon needs the observer's offset from the Earth's centre (WGS84, sea level):
// in local axes that offset is (0, n0, u0) Earth radii.
export function observer(site) {
  const lat = site.lat * D2R
  const s = Math.sin(lat)
  const c = Math.cos(lat)
  const q = (1 - FLATTENING) * (1 - FLATTENING)
  const C = 1 / Math.sqrt(c * c + q * s * s)
  return { lonDeg: site.lon, sinLat: s, cosLat: c, u0: 1 / C, n0: C * s * c * (q - 1) }
}
