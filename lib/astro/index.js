// Nightfall astronomy: positions. See docs/ASTRONOMY.md.
// UTC milliseconds in, degrees out. Longitude east-positive, azimuth clockwise from true north.
// Altitudes are geometric: no refraction, no terrain, no observer height.
import {
  D2R, R2D, daysJ2000, gmstDeg, sunVec, moonVec, moonPhase, precession, mulMV, observer
} from './ephem.js'

// Sagittarius A*, J2000/ICRS (Reid & Brunthaler 2004: 17h45m40.04s, -29d00m28.1s).
export const SGR_A = { raDeg: 266.4168, decDeg: -29.0078 }
const SGR_A_VEC = raDecVec(SGR_A.raDeg, SGR_A.decDeg)

// Within 5 deg of the zenith a compass bearing no longer helps; callers should say "Overhead".
export const OVERHEAD_ALT_DEG = 85

export function wrap360(deg) {
  const r = deg - 360 * Math.floor(deg / 360)
  return r >= 360 ? 0 : r // tiny negative inputs round up to 360
}

export function wrap180(deg) {
  return wrap360(deg + 180) - 180 // -180 <= result < 180
}

const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
export function compassPoint(azDeg) {
  return POINTS[Math.floor(wrap360(azDeg + 22.5) / 45) % 8]
}

export function julianDate(utcMs) {
  return 2451545 + daysJ2000(utcMs)
}

// Local mean sidereal time, degrees.
export function lstDeg(utcMs, lonDeg) {
  return wrap360(gmstDeg(daysJ2000(utcMs)) + lonDeg)
}

function raDecVec(raDeg, decDeg) {
  const ra = raDeg * D2R
  const dec = decDeg * D2R
  const c = Math.cos(dec)
  return [c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec)]
}

// Rows are the local east, north and up axes in equatorial coordinates of date.
function localAxes(utcMs, site) {
  const th = lstDeg(utcMs, site.lon) * D2R
  const lat = site.lat * D2R
  const ct = Math.cos(th)
  const st = Math.sin(th)
  const cl = Math.cos(lat)
  const sl = Math.sin(lat)
  return [-st, ct, 0, -sl * ct, -sl * st, cl, cl * ct, cl * st, sl]
}

function enuToHoriz(v) {
  const altDeg = Math.atan2(v[2], Math.sqrt(v[0] * v[0] + v[1] * v[1])) * R2D
  return { altDeg, azDeg: wrap360(Math.atan2(v[0], v[1]) * R2D), overhead: altDeg >= OVERHEAD_ALT_DEG }
}

// Row-major M with [east, north, up] = M * (J2000 equatorial unit vector). Precession included.
export function makeSkyFrame(utcMs, site) {
  const a = localAxes(utcMs, site)
  const p = precession(daysJ2000(utcMs))
  const m = []
  for (let r = 0; r < 9; r += 3) {
    for (let c = 0; c < 3; c++) m.push(a[r] * p[c] + a[r + 1] * p[c + 3] + a[r + 2] * p[c + 6])
  }
  return m
}

export function equToHoriz(raDeg, decDeg, utcMs, site) {
  const v = raDecVec(raDeg, decDeg)
  return enuToHoriz(mulMV(makeSkyFrame(utcMs, site), v[0], v[1], v[2]))
}

export function coreAt(utcMs, site) {
  return enuToHoriz(mulMV(makeSkyFrame(utcMs, site), SGR_A_VEC[0], SGR_A_VEC[1], SGR_A_VEC[2]))
}

export function sunAt(utcMs, site) {
  const v = sunVec(daysJ2000(utcMs))
  return enuToHoriz(mulMV(localAxes(utcMs, site), v[0], v[1], v[2]))
}

// Topocentric position of the Moon's centre, plus geocentric phase.
export function moonAt(utcMs, site) {
  const d = daysJ2000(utcMs)
  const v = moonVec(d)
  const e = mulMV(localAxes(utcMs, site), v[0], v[1], v[2])
  const o = observer(site)
  const h = enuToHoriz([e[0], e[1] - o.n0, e[2] - o.u0])
  const p = moonPhase(d)
  return {
    altDeg: h.altDeg, azDeg: h.azDeg, overhead: h.overhead,
    illum: p.illum, phaseDeg: p.phaseDeg, phaseName: p.phaseName, waxing: p.waxing
  }
}

// IAU galactic -> ICRS/J2000 unit vector (transpose of the Hipparcos catalogue matrix A_G).
export function galToEquVec(lDeg, bDeg) {
  const g = raDecVec(lDeg, bDeg)
  return [
    -0.0548755604 * g[0] + 0.4941094279 * g[1] - 0.867666149 * g[2],
    -0.8734370902 * g[0] - 0.44482963 * g[1] - 0.1980763734 * g[2],
    -0.4838350155 * g[0] + 0.7469822445 * g[1] + 0.4559837762 * g[2]
  ]
}
