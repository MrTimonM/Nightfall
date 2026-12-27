// Pure text and decisions for Tonight, Outlook, Moon, Location and Why. No @zos imports.
import { fmtTime, fmtDate, localParts, zoneLabel } from '../time/zones.js'

const MIN = 60000
const DAY = 86400000

/** '01:20–03:40', or '1:20–3:40 AM' when both ends share the same half-day. */
export function rangeText(win, zone, h12) {
  const b = fmtTime(win.endUtc, zone, h12)
  if (win.now) return 'Now–' + b
  const a = fmtTime(win.startUtc, zone, h12)
  if (h12 && a.slice(-3) === b.slice(-3)) return a.slice(0, -3) + '–' + b
  return a + '–' + b
}

/** Calendar date of a window. A window that crosses midnight shows both dates. */
export function windowDate(win, zone) {
  return spanDate(win.startUtc, win.endUtc, zone)
}

/** Label of an observing night: 'Tue 15–Wed 16 Jun'. */
export function nightDate(night, zone) {
  return spanDate(night.startUtc + MIN, night.endUtc - MIN, zone)
}

function spanDate(a, b, zone) {
  const da = fmtDate(a, zone)
  const db = fmtDate(b, zone)
  if (da === db) return da
  const pa = da.split(' ')
  const pb = db.split(' ')
  const first = pa[2] === pb[2] ? pa[0] + ' ' + pa[1] : da
  return first + '–' + db
}

/** Middle of a window, on a whole 10-minute step when that stays inside it. */
export function midpoint(win) {
  const mid = (win.startUtc + win.endUtc) / 2
  const step = Math.round(mid / (10 * MIN)) * 10 * MIN
  return step > win.startUtc && step < win.endUtc ? step : Math.round(mid)
}

const REASONS = {
  core_never_rises: ['Core below horizon', 'It never rises at this place'],
  core_low: ['Core stays low', 'Never 10° above the horizon'],
  no_darkness: ['No full darkness', 'Twilight lasts all night'],
  no_overlap: ['Core up by day', 'Too low when the sky is dark'],
  cloudy: ['Clouds likely', 'Poor forecast for this night'],
  moonlit: ['Bright Moon', 'Moonlight all through the window'],
}

export function reasonText(reason) {
  const r = REASONS[reason] || ['No window', 'Nothing suitable this night']
  return { headline: r[0], detail: r[1] }
}

function pct(x) {
  return Math.round(x) + '%'
}

export function moonImpact(win) {
  return win.moonFree ? 'Moon-free' : 'Moon up, ' + pct(win.moonIllum * 100) + ' lit'
}

/** Unknown cloud is never shown as zero. */
export function cloudText(win) {
  return win && typeof win.cloudPct === 'number' ? 'Cloud ' + pct(win.cloudPct) : ''
}

// 'cloudy' takes the place of 'moonlit' as the reason, so the Moon is read from the window.
function windowSub(result) {
  const w = result.window
  const moon = w.moonFree ? '' : ' · Moon ' + pct(w.moonIllum * 100)
  if (result.reason === 'cloudy') {
    return 'Clouds likely' + (typeof w.cloudPct === 'number' ? ' ' + pct(w.cloudPct) : '') + moon
  }
  return (result.weatherUsed ? 'Best viewing window' : 'Dark-sky window') + moon
}

/** What is left of a window: a start in the past becomes now. */
export function remaining(win, nowUtc) {
  return nowUtc > win.startUtc && nowUtc < win.endUtc ? { startUtc: nowUtc, endUtc: win.endUtc, now: true } : win
}

/** Title for the night on screen relative to the clock. */
export function titleFor(night, nowUtc, zone) {
  if (nowUtc >= night.startUtc && nowUtc < night.endUtc) return 'Tonight'
  if (night.dateKey === localParts(nowUtc, zone).key) return 'Tonight'
  if (night.dateKey === localParts(nowUtc + DAY, zone).key) return 'Tomorrow'
  return 'Next window'
}

/**
 * The main button. Live guidance is offered only while the core is above the horizon.
 * -> { label, action:'find'|'preview'|'search', utc? }
 */
export function pillFor(o) {
  const w = o.result.window && remaining(o.result.window, o.nowUtc)
  if (!w) return { label: 'Next window', action: 'search' }
  if (o.found) return { label: 'Preview', action: 'preview', utc: midpoint(w) }
  if (o.coreAltDeg > 0) return { label: 'Find core', action: 'find' }
  if (o.nextRiseUtc && o.nextRiseUtc < w.endUtc) {
    return { label: 'Preview rise', action: 'preview', utc: o.nextRiseUtc }
  }
  return { label: 'Preview window', action: 'preview', utc: midpoint(w) }
}

/** o = { result, zone, siteName, h12, nowUtc, coreAltDeg, nextRiseUtc, found } */
export function tonightView(o) {
  const r = o.result
  const w = r.window && remaining(r.window, o.nowUtc)
  const why = w ? null : reasonText(r.reason)
  return {
    title: titleFor(r.night, o.nowUtc, o.zone),
    headline: w ? rangeText(w, o.zone, o.h12) : why.headline,
    sub: w ? windowSub(r) : why.detail,
    place: (w ? windowDate(w.now ? { startUtc: w.endUtc, endUtc: w.endUtc } : w, o.zone) : nightDate(r.night, o.zone)) + ' · ' + o.siteName,
    previewUtc: w ? midpoint(w) : null,
    pill: pillFor(o),
  }
}

/** One Outlook row. A night without a window opens Why instead of the preview. */
export function outlookRow(r, zone, h12) {
  const w = r.window
  const date = nightDate(r.night, zone)
  const at = r.night.startUtc + 12 * 60 * MIN
  if (!w) {
    const why = reasonText(r.reason)
    return { date, main: why.headline, detail: why.detail, page: 'page/why', utc: at }
  }
  const cloud = cloudText(w)
  return {
    date,
    main: rangeText(w, zone, h12),
    detail: moonImpact(w) + (cloud ? ' · ' + cloud : ''),
    page: 'page/preview',
    utc: midpoint(w),
  }
}

/** Last instant with a real cloud value, or null. */
export function coverageEnd(hours) {
  let end = null
  for (const h of hours || []) {
    if (typeof h.cloudPct === 'number' && (end === null || h.utc > end)) end = h.utc
  }
  return end
}

export function coverageText(o) {
  if (o.demo) return 'Demo uses astronomy only. No cloud forecast.'
  if (!o.consent) return 'Astronomy only. Turn on the cloud forecast in Settings.'
  const end = coverageEnd(o.hours)
  if (end === null) return 'No cloud forecast yet. Times use astronomy only.'
  return 'Cloud forecast ends ' + fmtDate(end, o.zone) + ' ' + fmtTime(end, o.zone, o.h12) +
    '. Later nights use astronomy only. Weather data by Open-Meteo.com'
}

/** Rise and set lines for the Moon page. */
export function moonEvents(moon, zone, h12) {
  if (moon.state === 'always_up') return ['Up all night', 'No rise or set']
  if (moon.state === 'always_down') return ['Below the horizon', 'No rise or set']
  const at = (utc) => fmtDate(utc, zone).split(' ')[0] + ' ' + fmtTime(utc, zone, h12)
  return [
    moon.riseUtc ? 'Rises ' + at(moon.riseUtc) : 'No moonrise',
    moon.setUtc ? 'Sets ' + at(moon.setUtc) : 'No moonset',
  ]
}

export function moonOverlap(r) {
  const w = r.window
  if (!w) return 'There is no viewing window to affect.'
  if (w.moonFree) return 'The Moon is down for the whole viewing window.'
  return 'The Moon is up during the viewing window and will brighten the sky.'
}

/**
 * Disc geometry for a lit fraction. The terminator is half an ellipse with this
 * horizontal radius (share of the disc radius); `gibbous` says which side it bulges to.
 */
export function moonDisc(illum) {
  const k = Math.max(0, Math.min(1, illum))
  return { rx: Math.abs(1 - 2 * k), gibbous: k > 0.5 }
}

// ---- Manual coordinates ----

// Every UTC offset in use, in minutes.
const OFFSETS = [
  -720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -150, -120, -60, 0, 60, 120, 180, 210, 240, 270,
  300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 720, 765, 780, 825, 840,
]

/** The next offset up (dir 1) or down (dir -1). Stops at the ends. */
export function stepOffset(min, dir) {
  const next = dir > 0 ? OFFSETS.find((o) => o > min) : OFFSETS.filter((o) => o < min).pop()
  return next === undefined ? min : next
}

export function fieldText(name, value) {
  if (name === 'offset') return zoneLabel({ kind: 'fixed', offsetMin: value }, 0)
  const side = name === 'lat' ? (value < 0 ? 'S' : 'N') : value < 0 ? 'W' : 'E'
  return Math.abs(value).toFixed(2) + '° ' + side
}

export function coordText(site) {
  return fieldText('lat', site.lat) + ', ' + fieldText('lon', site.lon)
}

/** A rough age such as 'just now', '12 min ago', '3 h ago' or '5 days ago'. */
export function ageText(utc, nowUtc) {
  const m = Math.max(0, Math.round((nowUtc - utc) / MIN))
  if (m < 2) return 'just now'
  if (m < 60) return m + ' min ago'
  if (m < 48 * 60) return Math.round(m / 60) + ' h ago'
  return Math.round(m / 1440) + ' days ago'
}

// ---- Bounded work in small timer batches ----

/**
 * Runs createWindowSearch() a few nights per timer tick.
 * o = { search, limit, batch?, later(fn, ms), onProgress(searched), onDone(result|null) }
 */
export function runSearch(o) {
  let live = true
  let timer = null
  function tick() {
    if (!live) return
    const s = o.search.step(o.batch || 2)
    if (s.done || s.result || s.searched >= o.limit) {
      live = false
      o.onDone(s.result || null, s.searched)
      return
    }
    o.onProgress(s.searched)
    timer = o.later(tick, 20)
  }
  timer = o.later(tick, 20)
  return {
    cancel(clear) {
      if (!live) return
      live = false
      if (clear) clear(timer)
      o.search.cancel()
    },
  }
}
