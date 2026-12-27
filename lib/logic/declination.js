// Magnetic declination from the World Magnetic Model 2025 (NOAA NCEI / British Geological Survey,
// public domain). Pure. Degrees, east positive: trueHeading = magneticHeading + declination.
// Coefficients: https://www.ncei.noaa.gov/sites/default/files/2024-12/WMM2025COF.zip (WMM2025.COF)
// Valid 2025.0 to 2030.0. Dates outside are clamped to that range rather than extrapolated.

const EPOCH = 2025
const VALID_YEARS = 5
const NMAX = 12
const A_REF = 6371.2 // geomagnetic reference radius, km
const WGS_A = 6378.137
const WGS_E2 = 0.0066943799901413165
const RAD = Math.PI / 180
// Below this horizontal field (nT) NOAA calls it the blackout zone: a compass is not usable.
const BLACKOUT_NT = 2000

// For n = 1..12, m = 0..n: g, h (nT), then their yearly change (nT/yr).
const COEFFS = [
  -29351.8,0,12,0, -1410.8,4545.4,9.7,-21.5,
  -2556.6,0,-11.6,0, 2951.1,-3133.6,-5.2,-27.7, 1649.3,-815.1,-8,-12.1,
  1361,0,-1.3,0, -2404.1,-56.6,-4.2,4, 1243.8,237.5,0.4,-0.3, 453.6,-549.5,-15.6,-4.1,
  895,0,-1.6,0, 799.5,278.6,-2.4,-1.1, 55.7,-133.9,-6,4.1, -281.1,212,5.6,1.6, 12.1,-375.6,-7,-4.4,
  -233.2,0,0.6,0, 368.9,45.4,1.4,-0.5, 187.2,220.2,0,2.2, -138.7,-122.9,0.6,0.4, -142,43,2.2,1.7,
  20.9,106.1,0.9,1.9,
  64.4,0,-0.2,0, 63.8,-18.4,-0.4,0.3, 76.9,16.8,0.9,-1.6, -115.7,48.8,1.2,-0.4, -40.9,-59.8,-0.9,0.9,
  14.9,10.9,0.3,0.7, -60.7,72.7,0.9,0.9,
  79.5,0,0,0, -77,-48.9,-0.1,0.6, -8.8,-14.4,-0.1,0.5, 59.3,-1,0.5,-0.8, 15.8,23.4,-0.1,0, 2.5,-7.4,-0.8,-1,
  -11.1,-25.1,-0.8,0.6, 14.2,-2.3,0.8,-0.2,
  23.2,0,-0.1,0, 10.8,7.1,0.2,-0.2, -17.5,-12.6,0,0.5, 2,11.4,0.5,-0.4, -21.7,-9.7,-0.1,0.4,
  16.9,12.7,0.3,-0.5, 15,0.7,0.2,-0.6, -16.8,-5.2,0,0.3, 0.9,3.9,0.2,0.2,
  4.6,0,0,0, 7.8,-24.8,-0.1,-0.3, 3,12.2,0.1,0.3, -0.2,8.3,0.3,-0.3, -2.5,-3.3,-0.3,0.3, -13.1,-5.2,0,0.2,
  2.4,7.2,0.3,-0.1, 8.6,-0.6,-0.1,-0.2, -8.7,0.8,0.1,0.4, -12.9,10,-0.1,0.1,
  -1.3,0,0.1,0, -6.4,3.3,0,0, 0.2,0,0.1,0, 2,2.4,0.1,-0.2, -1,5.3,0,0.1, -0.6,-9.1,-0.3,-0.1, -0.9,0.4,0,0.1,
  1.5,-4.2,-0.1,0, 0.9,-3.8,-0.1,-0.1, -2.7,0.9,0,0.2, -3.9,-9.1,0,0,
  2.9,0,0,0, -1.5,0,0,0, -2.5,2.9,0,0.1, 2.4,-0.6,0,0, -0.6,0.2,0,0.1, -0.1,0.5,-0.1,0, -0.6,-0.3,0,0,
  -0.1,-1.2,0,0.1, 1.1,-1.7,-0.1,0, -1,-2.9,-0.1,0, -0.2,-1.8,-0.1,0, 2.6,-2.3,-0.1,0,
  -2,0,0,0, -0.2,-1.3,0,0, 0.3,0.7,0,0, 1.2,1,0,-0.1, -1.3,-1.4,0,0.1, 0.6,0,0,0, 0.6,0.6,0.1,0, 0.5,-0.1,0,0,
  -0.1,0.8,0,0, -0.4,0.1,0,0, -0.2,-1,-0.1,0, -1.3,0.1,0,0, -0.7,0.2,-0.1,-0.1,
]

function decimalYear(utcMs) {
  const y = new Date(utcMs).getUTCFullYear()
  const a = Date.UTC(y, 0, 1)
  return y + (utcMs - a) / (Date.UTC(y + 1, 0, 1) - a)
}

// Horizontal field at a WGS84 position. Returns {north, east} in nT.
export function horizontalField(lat, lon, year, altKm) {
  const t = Math.min(VALID_YEARS, Math.max(0, year - EPOCH))
  // The east component divides by cos(lat), so stay a hair off the poles.
  const phi = Math.max(-89.9999, Math.min(89.9999, lat)) * RAD
  const lam = lon * RAD
  const h = altKm || 0
  const sp = Math.sin(phi)
  const cp = Math.cos(phi)
  const rc = WGS_A / Math.sqrt(1 - WGS_E2 * sp * sp)
  const p = (rc + h) * cp
  const z = (rc * (1 - WGS_E2) + h) * sp
  const r = Math.sqrt(p * p + z * z)
  const ct = z / r // cos of geocentric colatitude
  const st = p / r

  // Schmidt semi-normalised Legendre functions and their colatitude derivatives.
  const W = NMAX + 1
  const P = [1]
  const D = [0]
  let north = 0
  let east = 0
  let down = 0
  let k = 0
  let ratio = (A_REF / r) * (A_REF / r)
  for (let n = 1; n <= NMAX; n++) {
    ratio *= A_REF / r
    for (let m = 0; m <= n; m++) {
      const i = n * W + m
      if (m === n) {
        const f = n === 1 ? 1 : Math.sqrt((2 * n - 1) / (2 * n))
        const j = (n - 1) * W + n - 1
        P[i] = f * st * P[j]
        D[i] = f * (st * D[j] + ct * P[j])
      } else {
        const j = (n - 1) * W + m
        const q = Math.sqrt((n - 1) * (n - 1) - m * m)
        const s = Math.sqrt(n * n - m * m)
        const p2 = q ? P[(n - 2) * W + m] : 0
        const d2 = q ? D[(n - 2) * W + m] : 0
        P[i] = ((2 * n - 1) * ct * P[j] - q * p2) / s
        D[i] = ((2 * n - 1) * (ct * D[j] - st * P[j]) - q * d2) / s
      }
      const g = COEFFS[k] + t * COEFFS[k + 2]
      const hh = COEFFS[k + 1] + t * COEFFS[k + 3]
      k += 4
      const c = Math.cos(m * lam)
      const s1 = Math.sin(m * lam)
      const v = g * c + hh * s1
      north += ratio * v * D[i]
      east += ratio * m * (g * s1 - hh * c) * P[i] / st
      down -= ratio * (n + 1) * v * P[i]
    }
  }
  // Rotate from geocentric to geodetic north.
  const psi = Math.atan2(ct, st) - phi
  return { north: north * Math.cos(psi) - down * Math.sin(psi), east }
}

function usable(lat, lon, utcMs) {
  return isFinite(lat) && isFinite(lon) && isFinite(utcMs) && Math.abs(lat) <= 90 && Math.abs(lon) <= 360 &&
    typeof lat === 'number' && typeof lon === 'number' && typeof utcMs === 'number'
}

// Declination at sea level. NaN when the inputs are not usable.
export function declinationDeg(lat, lon, utcMs) {
  if (!usable(lat, lon, utcMs)) return NaN
  const f = horizontalField(lat, lon, decimalYear(utcMs), 0)
  return Math.atan2(f.east, f.north) / RAD
}

// 'auto' assumes a magnetic reading. If the watch in fact reports true north, the heading would be
// off by the whole declination, so alignment is confirmed only where that stays inside the +/-5 deg band.
const AUTO_LIMIT_DEG = 3

// How to turn a raw compass angle into a true heading at this site:
//   correctionDeg  add this to the raw angle, exactly once
//   ambiguousDeg   possible error left because the reference (true or magnetic) is unknown
//   precise        whether an alignment confirmation is justified
export function headingReference(site, compassRef, utcMs) {
  if (compassRef === 'true') return { correctionDeg: 0, ambiguousDeg: 0, precise: true }
  if (!site || !usable(site.lat, site.lon, utcMs)) {
    return { correctionDeg: 0, ambiguousDeg: 180, precise: false }
  }
  const f = horizontalField(site.lat, site.lon, decimalYear(utcMs), 0)
  const dec = Math.atan2(f.east, f.north) / RAD
  const compassWorks = Math.sqrt(f.north * f.north + f.east * f.east) >= BLACKOUT_NT
  if (compassRef === 'magnetic') return { correctionDeg: dec, ambiguousDeg: 0, precise: compassWorks }
  const off = Math.abs(dec)
  return { correctionDeg: dec, ambiguousDeg: off, precise: compassWorks && off <= AUTO_LIMIT_DEG }
}
