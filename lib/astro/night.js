// Nightfall astronomy: observing nights and viewing windows. Rules in docs/ASTRONOMY.md.
// Pure. UTC milliseconds in and out. Nothing here promises that the core will be visible.
import {
  D2R, R2D, DAY_MS, SIDEREAL_DEG_PER_DAY, daysJ2000, gmstDeg, sunVec, moonVec, moonPhase, precession, mulMV, observer
} from './ephem.js'
import { SGR_A, wrap360 } from './index.js'
import { localParts, localToUtc } from '../time/zones.js'

const MIN_MS = 60000
const HOUR_MS = 3600000
const STEP_MS = 10 * MIN_MS // sampling step
const REFINE_MS = 20000 // bisection stops here, so a crossing is good to about 10 s
const MOON_HORIZON_DEG = -0.833 // usual rise/set convention: upper limb, 34' refraction

export const MIN_WINDOW_MS = 10 * MIN_MS // shorter stretches are not offered
export const SIMILAR_MS = 30 * MIN_MS // windows this close in length may be decided by cloud
export const CLOUD_MARGIN_PCT = 10 // smaller forecast differences are ignored
export const CLOUDY_PCT = 70 // mean cloud from here up gives reason 'cloudy'

// ---- nights -------------------------------------------------------------

function nightFor(y, mo, d, zone) {
  const day = new Date(Date.UTC(y, mo - 1, d))
  const startUtc = localToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 12, 0, zone)
  const next = new Date(day.getTime() + DAY_MS)
  const endUtc = localToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 12, 0, zone)
  return { startUtc, endUtc, dateKey: day.toISOString().slice(0, 10) }
}

// Local noon to next local noon. Before noon the night belongs to the previous evening.
export function observingNight(utcMs, zone) {
  const p = localParts(utcMs, zone)
  return nightFor(p.y, p.mo, p.h < 12 ? p.d - 1 : p.d, zone)
}

export function addNights(night, n, zone) {
  const k = night.dateKey.split('-')
  return nightFor(+k[0], +k[1], +k[2] + n, zone)
}

// ---- geometry over one night --------------------------------------------

// The core has a fixed place among the stars, so its crossings have a closed form.
function coreTrack(utcMs, site) {
  const d = daysJ2000(utcMs)
  const ra = SGR_A.raDeg * D2R
  const dec = SGR_A.decDeg * D2R
  const c = Math.cos(dec)
  const v = mulMV(precession(d), c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec))
  const lat = site.lat * D2R
  const a = Math.sin(lat) * v[2]
  const b = Math.cos(lat) * Math.sqrt(1 - v[2] * v[2])
  const perMs = SIDEREAL_DEG_PER_DAY / DAY_MS
  const h0 = gmstDeg(d) + site.lon - Math.atan2(v[1], v[0]) * R2D
  const transit = utcMs - (h0 - 360 * Math.round(h0 / 360)) / perMs // the one nearest utcMs
  const period = 360 / perMs
  const maxAlt = Math.asin(Math.min(1, a + b)) * R2D
  return {
    transit, period, maxAlt,
    altAt(t) {
      return Math.asin(Math.max(-1, Math.min(1, a + b * Math.cos((t - transit) * perMs * D2R)))) * R2D
    },
    // Half the time spent above altDeg per turn: 0 = never, Infinity = always.
    halfUp(altDeg) {
      const c0 = (Math.sin(altDeg * D2R) - a) / b
      if (c0 >= 1) return 0
      if (c0 <= -1) return Infinity
      return (Math.acos(c0) * R2D) / perMs
    }
  }
}

function coreSpans(core, altDeg, start, end) {
  const half = core.halfUp(altDeg)
  if (half === 0) return []
  if (half === Infinity) return [[start, end]]
  const out = []
  for (let k = -2; k <= 2; k++) {
    const mid = core.transit + k * core.period
    const s = Math.max(start, mid - half)
    const e = Math.min(end, mid + half)
    if (e > s) out.push([s, e])
  }
  return out
}

function coreRiseAfter(core, utcMs) {
  const half = core.halfUp(0)
  if (half === 0 || half === Infinity) return null
  const rise = core.transit - half
  return rise + core.period * Math.ceil((utcMs - rise) / core.period)
}

function coreEventIn(t, start, end) {
  return t !== null && t >= start && t <= end ? t : null
}

// Sun and Moon move smoothly against the stars, so each is computed at a few times and
// interpolated with parabolas (error under 0.003 deg). Only the Earth's rotation is per sample.
function smoothVec(fn, start, end, parts) {
  const h = (end - start) / parts
  const p = []
  for (let i = 0; i <= parts; i++) p.push(fn(daysJ2000(start + i * h)))
  return (t, out) => {
    const x = (t - start) / h
    let i = Math.round(x)
    i = i < 1 ? 1 : i > parts - 1 ? parts - 1 : i
    const u = x - i
    const w0 = (u * (u - 1)) / 2
    const w1 = 1 - u * u
    const w2 = (u * (u + 1)) / 2
    const a = p[i - 1]
    const b = p[i]
    const c = p[i + 1]
    out[0] = w0 * a[0] + w1 * b[0] + w2 * c[0]
    out[1] = w0 * a[1] + w1 * b[1] + w2 * c[1]
    out[2] = w0 * a[2] + w1 * b[2] + w2 * c[2]
  }
}

function lstFn(start, site) {
  const base = wrap360(gmstDeg(daysJ2000(start)) + site.lon) * D2R
  const perMs = (SIDEREAL_DEG_PER_DAY * D2R) / DAY_MS
  return (t) => base + (t - start) * perMs
}

// Positive while the Sun is at or below altDeg.
function sunDarkFn(start, end, site, altDeg) {
  const at = smoothVec(sunVec, start, end, 2)
  const lst = lstFn(start, site)
  const o = observer(site)
  const limit = Math.sin(altDeg * D2R)
  const v = [0, 0, 0]
  return (t) => {
    at(t, v)
    const th = lst(t)
    return limit - (o.cosLat * (Math.cos(th) * v[0] + Math.sin(th) * v[1]) + o.sinLat * v[2])
  }
}

// Positive while the Moon is below the rise/set horizon, seen from the site (parallax included).
function moonDownFn(start, end, site) {
  const at = smoothVec(moonVec, start, end, 4)
  const lst = lstFn(start, site)
  const o = observer(site)
  const limit = Math.sin(MOON_HORIZON_DEG * D2R)
  const v = [0, 0, 0]
  return (t) => {
    at(t, v)
    const th = lst(t)
    const x = Math.cos(th) * v[0] + Math.sin(th) * v[1]
    const e = Math.cos(th) * v[1] - Math.sin(th) * v[0]
    const n = o.cosLat * v[2] - o.sinLat * x - o.n0
    const u = o.cosLat * x + o.sinLat * v[2] - o.u0
    return limit * Math.sqrt(e * e + n * n + u * u) - u
  }
}

// Stretches of [start, end] where f >= 0.
function spansWhere(f, start, end) {
  const n = Math.max(1, Math.ceil((end - start) / STEP_MS))
  const h = (end - start) / n
  const out = []
  let on = f(start) >= 0
  let from = start
  for (let i = 1; i <= n; i++) {
    const now = f(start + i * h) >= 0
    if (now === on) continue
    let lo = start + (i - 1) * h
    let hi = lo + h
    while (hi - lo > REFINE_MS) {
      const mid = (lo + hi) / 2
      if (f(mid) >= 0 === on) lo = mid
      else hi = mid
    }
    const x = (lo + hi) / 2
    if (on) out.push([from, x])
    from = x
    on = now
  }
  if (on) out.push([from, end])
  return out
}

function intersect(a, b) {
  const out = []
  for (const p of a) {
    for (const q of b) {
      const s = Math.max(p[0], q[0])
      const e = Math.min(p[1], q[1])
      if (e > s) out.push([s, e])
    }
  }
  return out
}

function longEnough(spans) {
  return spans.filter((s) => s[1] - s[0] >= MIN_WINDOW_MS)
}

// ---- weather ------------------------------------------------------------

// Mean forecast cloud over [start, end]. Each hourly value stands for the hour centred on it.
// Unknown hours are left out, never counted as clear; under half coverage the answer is null.
function meanCloud(clouds, start, end) {
  if (!clouds || end <= start) return null
  let sum = 0
  let known = 0
  for (const h of clouds) {
    if (!h || typeof h.cloudPct !== 'number' || !(h.cloudPct >= 0 && h.cloudPct <= 100)) continue
    const w = Math.min(end, h.utc + HOUR_MS / 2) - Math.max(start, h.utc - HOUR_MS / 2)
    if (w > 0) {
      sum += w * h.cloudPct
      known += w
    }
  }
  return known * 2 >= end - start ? Math.round(sum / known) : null
}

// ---- windows ------------------------------------------------------------

// Split each dark, high-core interval into Moon-free and moonlit parts of useful length.
// Without a useful Moon-free part the interval stays whole and is marked moonlit.
function splitByMoon(intervals, moonDown) {
  const out = []
  for (const iv of intervals) {
    const free = longEnough(intersect([iv], moonDown))
    let from = iv[0]
    for (const f of free) {
      if (f[0] - from >= MIN_WINDOW_MS) out.push({ s: from, e: f[0], free: false })
      out.push({ s: f[0], e: f[1], free: true })
      from = f[1]
    }
    if (iv[1] - from >= MIN_WINDOW_MS) out.push({ s: from, e: iv[1], free: false })
  }
  return out
}

function makeWindow(part, core, illum, clouds, fromUtc) {
  let peakUtc = core.altAt(part.s) >= core.altAt(part.e) ? part.s : part.e
  for (let k = -2; k <= 2; k++) {
    const t = core.transit + k * core.period
    if (t > part.s && t < part.e) peakUtc = t
  }
  return {
    startUtc: Math.round(part.s),
    endUtc: Math.round(part.e),
    peakUtc: Math.round(peakUtc),
    peakAltDeg: core.altAt(peakUtc),
    moonFree: part.free,
    moonIllum: illum,
    cloudPct: meanCloud(clouds, Math.max(part.s, fromUtc), part.e)
  }
}

// Order: useful time left, Moon-free, longer (whole minutes), higher peak, earlier.
// Then cloud may promote one window of the same kind and similar length.
function rankWindows(windows, fromUtc) {
  const left = (w) => w.endUtc - Math.max(w.startUtc, fromUtc)
  const useful = (w) => (left(w) >= MIN_WINDOW_MS ? 1 : 0)
  const mins = (w) => Math.round(left(w) / MIN_MS)
  const list = windows.slice().sort((a, b) =>
    useful(b) - useful(a) ||
    (b.moonFree ? 1 : 0) - (a.moonFree ? 1 : 0) ||
    mins(b) - mins(a) ||
    b.peakAltDeg - a.peakAltDeg ||
    a.startUtc - b.startUtc)
  const first = list[0]
  let pick = 0
  if (first && first.cloudPct !== null) {
    for (let i = 1; i < list.length; i++) {
      const w = list[i]
      if (w.cloudPct === null || w.moonFree !== first.moonFree || useful(w) !== useful(first)) continue
      if (left(first) - left(w) > SIMILAR_MS || first.cloudPct - w.cloudPct < CLOUD_MARGIN_PCT) continue
      if (w.cloudPct < list[pick].cloudPct) pick = i
    }
  }
  if (pick > 0) list.unshift(list.splice(pick, 1)[0])
  return { list, byCloud: pick > 0 }
}

// ---- wording ------------------------------------------------------------

function deg(x) {
  return Math.round(x) + '°'
}

function explain(r, minAltDeg, sunAltDeg, overlapped, byCloud) {
  const w = r.window
  const why = []
  if (!w) {
    if (r.reason === 'no_darkness') {
      why.push('The Sun stays less than ' + deg(-sunAltDeg) + ' below the horizon.')
      why.push('The sky does not get fully dark on this night.')
    }
    if (r.maxCoreAltDeg <= 0) why.push('The core never rises at this latitude.')
    else if (r.maxCoreAltDeg < minAltDeg) {
      const top = Math.floor(r.maxCoreAltDeg * 10) / 10
      why.push('The core climbs only to ' + top + '° here.')
      why.push('Nightfall needs ' + deg(minAltDeg) + ' to clear low haze.')
    } else if (r.reason === 'no_overlap') {
      why.push(overlapped
        ? 'Full darkness and a high core overlap for under 10 minutes.'
        : 'The core is not above ' + deg(minAltDeg) + ' during full darkness.')
    }
    return why
  }
  why.push('Full darkness, with the core at least ' + deg(minAltDeg) + ' up.')
  const lit = Math.round(w.moonIllum * 100)
  if (w.moonFree) why.push('The Moon is down for this whole window.')
  else why.push('The Moon is up, ' + lit + '% lit' + (lit >= 25 ? '. Its light can wash out the core.' : '.'))
  why.push('The core gets as high as ' + deg(w.peakAltDeg) + '.')
  if (byCloud) why.push('Picked for less cloud than a similar window.')
  else if (r.windows.some((o) => o !== w && o.moonFree === w.moonFree)) why.push('This is the longest suitable stretch.')
  if (w.cloudPct === null) why.push('Cloud is unknown for this window.')
  else if (r.reason === 'cloudy') why.push('Clouds likely: the forecast averages ' + w.cloudPct + '%.')
  else why.push('The forecast averages ' + w.cloudPct + '% cloud.')
  why.push('Hills, haze and city lights can still hide it.')
  return why
}

// ---- public -------------------------------------------------------------

// fromUtc: windows that ended before it are dropped and ranking uses the time left. Window start
// and end times are never clipped. If every window has ended, fromUtc is ignored.
export function analyseNight(night, site, opts) {
  const o = opts || {}
  const minAltDeg = o.minAltDeg === undefined ? 10 : o.minAltDeg
  const sunAltDeg = o.sunAltDeg === undefined ? -18 : o.sunAltDeg
  const start = night.startUtc
  const end = night.endUtc
  const middle = (start + end) / 2

  const core = coreTrack(middle, site)
  const darkSpans = spansWhere(sunDarkFn(start, end, site, sunAltDeg), start, end)
  const moonDown = spansWhere(moonDownFn(start, end, site), start, end)
  const phase = moonPhase(daysJ2000(middle))

  let dark = null
  for (const s of darkSpans) {
    if (!dark || s[1] - s[0] > dark[1] - dark[0]) dark = s
  }

  let riseUtc = null
  let setUtc = null
  for (const s of moonDown) {
    if (setUtc === null && s[0] > start) setUtc = Math.round(s[0])
    if (riseUtc === null && s[1] < end) riseUtc = Math.round(s[1])
  }
  const state = riseUtc !== null
    ? (setUtc !== null ? 'normal' : 'no_set')
    : setUtc !== null ? 'no_rise' : moonDown.length ? 'always_down' : 'always_up'

  const overlap = intersect(darkSpans, coreSpans(core, minAltDeg, start, end))
  const all = splitByMoon(longEnough(overlap), moonDown)
    .map((p) => makeWindow(p, core, phase.illum, o.clouds, o.fromUtc || 0))
  const ahead = o.fromUtc ? all.filter((w) => w.endUtc > o.fromUtc) : all
  const ranked = ahead.length ? rankWindows(ahead, o.fromUtc || 0) : rankWindows(all, 0)
  const window = ranked.list[0] || null

  let reason = 'ok'
  if (window) {
    if (window.cloudPct !== null && window.cloudPct >= CLOUDY_PCT) reason = 'cloudy'
    else if (!window.moonFree) reason = 'moonlit'
  } else if (!dark) reason = 'no_darkness'
  else if (core.maxAlt <= 0) reason = 'core_never_rises'
  else if (core.maxAlt < minAltDeg) reason = 'core_low'
  else reason = 'no_overlap'

  const rise = coreEventIn(coreRiseAfter(core, start), start, end)
  const upHalf = core.halfUp(0)
  let set = null
  if (upHalf > 0 && upHalf !== Infinity) {
    const s = core.transit + upHalf
    set = coreEventIn(s + core.period * Math.ceil((start - s) / core.period), start, end)
  }

  const result = {
    night,
    reason,
    window,
    windows: ranked.list,
    dark: dark ? { startUtc: Math.round(dark[0]), endUtc: Math.round(dark[1]) } : null,
    coreRiseUtc: rise === null ? null : Math.round(rise),
    coreSetUtc: set === null ? null : Math.round(set),
    maxCoreAltDeg: core.maxAlt,
    moon: { illum: phase.illum, phaseDeg: phase.phaseDeg, phaseName: phase.phaseName, riseUtc, setUtc, state },
    weatherUsed: window !== null && window.cloudPct !== null,
    why: []
  }
  result.why = explain(result, minAltDeg, sunAltDeg, overlap.length > 0, ranked.byCloud)
  return result
}

// The night to show now. Rolls to the next one when this night has nothing left: its windows
// have ended or, without windows, darkness has ended (06:00 local when there was no darkness).
export function tonight(nowUtc, site, opts) {
  const o = Object.assign({}, opts, { fromUtc: nowUtc })
  const night = observingNight(nowUtc, site.zone)
  const r = analyseNight(night, site, o)
  let over
  if (r.window) over = r.window.endUtc <= nowUtc
  else over = nowUtc >= (r.dark ? r.dark.endUtc : night.startUtc + 18 * HOUR_MS)
  if (!over) return { result: r, rolledOver: false }
  return { result: analyseNight(addNights(night, 1, site.zone), site, o), rolledOver: true }
}

// Cheap test used by the search: does this night have any window at all? The Moon is not needed.
function hasWindow(night, site, minAltDeg, sunAltDeg) {
  const { startUtc, endUtc } = night
  const high = longEnough(coreSpans(coreTrack((startUtc + endUtc) / 2, site), minAltDeg, startUtc, endUtc))
  if (!high.length) return false
  const f = sunDarkFn(startUtc, endUtc, site, sunAltDeg)
  return high.some((s) => longEnough(spansWhere(f, s[0], s[1])).length > 0)
}

// Looks for the first night with a window, starting with fromNight itself. Call step(n) from a
// timer. Gives up after maxNights, or at once where the core never clears the altitude limit.
export function createWindowSearch(fromNight, site, opts) {
  const o = opts || {}
  const maxNights = o.maxNights === undefined ? 400 : o.maxNights
  const minAltDeg = o.minAltDeg === undefined ? 10 : o.minAltDeg
  const sunAltDeg = o.sunAltDeg === undefined ? -18 : o.sunAltDeg
  let night = fromNight
  let searched = 0
  let result = null
  // 0.1 deg of slack covers precession over the search range.
  let done = maxNights <= 0 || coreTrack(fromNight.startUtc, site).maxAlt < minAltDeg - 0.1
  return {
    step(nNights) {
      for (let i = 0; i < nNights && !done; i++) {
        searched++
        if (hasWindow(night, site, minAltDeg, sunAltDeg)) {
          result = analyseNight(night, site, o)
          done = result.window !== null
          if (!done) result = null
        }
        if (!done && searched >= maxNights) done = true
        if (!done) night = addNights(night, 1, site.zone)
      }
      return { done, result, searched }
    },
    cancel() {
      done = true
      result = null
    }
  }
}

// Next time the core crosses the geometric horizon upwards; null if it never does here,
// never sets, or does not rise within maxHours.
export function nextCoreRise(utcMs, site, maxHours) {
  const t = coreRiseAfter(coreTrack(utcMs, site), utcMs)
  if (t === null || t > utcMs + (maxHours === undefined ? 48 : maxHours) * HOUR_MS) return null
  return Math.round(t)
}
