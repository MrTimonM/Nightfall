// Decision logic for Live Finder. Pure: no @zos imports, no clock, no drawing.
// The page feeds in sky positions and compass readings and draws the view that update() returns.
//
// Modes: LIVE, APPROX, CALIBRATE, STALE, WAIT, MANUAL, DEMO are guidance states;
//        BELOW, BRIGHT, OVERHEAD, NO_SITE need no heading at all.
import { turnErrorDeg, createHeadingFilter, createAligner } from './heading.js'
import { compassPoint, wrap360 } from '../astro/index.js'

export const STALE_MS = 2000 // no reading for this long: stop guiding
export const FIRST_READING_MS = 6000 // never any reading for this long: treat as no compass
export const SETTLE_MS = 1200 // right after start the sensor reports "not calibrated" for a moment
export const DARK_SUN_ALT = -18
export const ARC_LIMIT_DEG = 112 // the target is drawn on the arc only up to this turn

const LABELS = {
  LIVE: ['LIVE', 'live'],
  APPROX: ['APPROX', 'warn'],
  CALIBRATE: ['CALIBRATE', 'warn'],
  STALE: ['STALE', 'warn'],
  WAIT: ['WAITING', 'muted'],
  MANUAL: ['MANUAL', 'muted'],
  DEMO: ['DEMO', 'warn'],
  BELOW: ['NOT UP', 'muted'],
  BRIGHT: ['TOO BRIGHT', 'warn'],
  OVERHEAD: ['OVERHEAD', 'accent'],
  NO_SITE: ['NO LOCATION', 'warn'],
}

/**
 * Picks the mode from plain facts.
 * s: { site, demo, core:{altDeg,overhead}|null, sunAltDeg, available, precise, sinceStartMs,
 *      reading:{ageMs, calibrated, headingDeg}|null }
 */
export function pickMode(s) {
  if (!s.site || !s.core) return 'NO_SITE'
  if (s.core.altDeg <= 0) return 'BELOW'
  if (s.sunAltDeg > DARK_SUN_ALT) return 'BRIGHT'
  if (s.core.overhead) return 'OVERHEAD'
  if (s.demo) return 'DEMO'
  if (!s.available) return 'MANUAL'
  if (!s.reading) return s.sinceStartMs > FIRST_READING_MS ? 'MANUAL' : 'WAIT'
  if (s.reading.ageMs > STALE_MS) return 'STALE'
  if (!s.reading.calibrated) return s.sinceStartMs < SETTLE_MS ? 'WAIT' : 'CALIBRATE'
  return s.precise ? 'LIVE' : 'APPROX'
}

/** Whole degrees that do not flicker between two neighbours, and one side near 180 degrees. */
export function createSteadyTurn() {
  let shown = null
  let side = 1
  return {
    reset() {
      shown = null
    },
    push(errDeg) {
      const a = Math.abs(errDeg)
      if (shown === null || a < 170) side = errDeg < 0 ? -1 : 1
      if (shown === null || Math.abs(a - shown) > 0.7) shown = Math.round(a)
      return { deg: shown, side }
    },
  }
}

export function turnText(turn, approx) {
  if (turn.deg >= 170) return 'Turn around'
  if (turn.deg === 0) return 'Hold steady'
  return (approx ? '~' : '') + turn.deg + '° ' + (turn.side < 0 ? 'left' : 'right')
}

export function lookUpText(altDeg) {
  const a = Math.round(altDeg)
  return a < 1 ? 'At the horizon' : 'Look up ' + a + '°'
}

export function bearingText(azDeg) {
  return (Math.round(wrap360(azDeg)) % 360) + '° true'
}

/**
 * opts: { site, demo, available, startMs }
 * All tMs values must come from one clock (the page uses Date.now()).
 */
export function createFinder(opts) {
  const filter = createHeadingFilter()
  const aligner = createAligner()
  const steady = createSteadyTurn()
  let core = null
  let sunAlt = -90
  let ref = { correctionDeg: 0, ambiguousDeg: 0, precise: false }
  let available = !!opts.available
  let startMs = opts.startMs || 0
  let last = null // { headingDeg (true), calibrated, tMs }
  let sim = null
  let usableBefore = false

  function forget() {
    filter.reset()
    aligner.reset()
    steady.reset()
    usableBefore = false
  }

  return {
    setTarget(c, sunAltDeg) {
      core = c
      sunAlt = sunAltDeg
    },
    setReference(r) {
      if (r) ref = r
    },
    setAvailable(on) {
      available = !!on
    },
    /** Demo only: the simulated true heading. */
    simulate(deg) {
      sim = wrap360(deg)
    },
    simulated: () => sim,
    /** Raw compass reading. Ignored in demo, so simulated and real data can never mix. */
    onReading(r, tMs) {
      if (opts.demo) return
      if (!r.calibrated) {
        last = { headingDeg: null, calibrated: false, tMs }
        forget()
        return
      }
      // Calibrated but no heading. Before the first reading: keep waiting. After it: the sensor went
      // quiet (the adapter re-reads a watch that is merely still), so the old heading is stale now.
      if (typeof r.headingDeg !== 'number' || !isFinite(r.headingDeg)) {
        if (last && !last.calibrated) last = null
        else if (last) last.tMs = -Infinity
        return
      }
      if (last && tMs - last.tMs > STALE_MS) forget()
      last = { headingDeg: wrap360(filter.push(r.headingDeg, tMs) + (ref.correctionDeg || 0)), calibrated: true, tMs }
    },
    /** Call after a pause: old readings must not survive it. */
    restart(tMs) {
      last = null
      startMs = tMs
      forget()
    },
    update(tMs) {
      const mode = pickMode({
        site: opts.site,
        demo: opts.demo,
        core,
        sunAltDeg: sunAlt,
        available,
        precise: ref.precise,
        sinceStartMs: tMs - startMs,
        reading: last && { ageMs: tMs - last.tMs, calibrated: last.calibrated, headingDeg: last.headingDeg },
      })
      const guiding = mode === 'LIVE' || mode === 'APPROX' || mode === 'DEMO'
      const v = {
        mode,
        label: LABELS[mode][0],
        tone: LABELS[mode][1],
        guiding,
        aligned: false,
        pulse: false,
        arrowDeg: 0,
        turn: 0,
        headingDeg: null,
        big: '',
        sub: '',
        note: '', // up to two short lines
        note2: '',
      }
      if (!guiding) {
        if (usableBefore) forget()
        return describe(v, core)
      }
      usableBefore = true
      const heading = mode === 'DEMO' ? sim || 0 : last.headingDeg
      const err = turnErrorDeg(core.azDeg, heading)
      const al = aligner.update({ errDeg: err, tMs, usable: true })
      const turn = steady.push(err)
      v.headingDeg = heading
      v.aligned = al.aligned
      v.pulse = al.pulse && mode !== 'APPROX'
      v.arrowDeg = Math.round(err)
      v.turn = turn.deg * turn.side
      v.big = al.aligned ? (mode === 'APPROX' ? 'Roughly facing core' : 'Facing core') : turnText(turn, mode === 'APPROX')
      v.sub = lookUpText(core.altDeg)
      if (mode === 'APPROX') v.note = 'Settings > Compass'
      return v
    },
  }
}

/** Static texts for the states that do not guide. */
function describe(v, core) {
  const where = core ? compassPoint(core.azDeg) : ''
  if (v.mode === 'CALIBRATE' || v.mode === 'STALE' || v.mode === 'WAIT') {
    // Still useful without a compass reading.
    v.note = 'Core ' + where + ' · ' + bearingText(core.azDeg)
    v.note2 = lookUpText(core.altDeg)
  }
  switch (v.mode) {
    case 'CALIBRATE':
      v.big = 'Calibrate compass'
      v.sub = 'Move your wrist in a figure 8'
      break
    case 'STALE':
      v.big = 'Compass paused'
      v.sub = 'Move the watch a little'
      break
    case 'WAIT':
      v.big = 'Starting compass'
      v.sub = 'Hold flat and turn a little'
      break
    case 'MANUAL':
      v.big = 'Face ' + where
      v.sub = bearingText(core.azDeg)
      v.note = lookUpText(core.altDeg)
      break
    case 'OVERHEAD':
      v.big = 'Overhead'
      v.sub = 'Look straight up'
      break
    case 'BELOW':
      v.big = 'Core below horizon'
      break
    case 'BRIGHT':
      v.big = 'Sky too bright'
      break
    default:
      v.big = 'Set a location'
      v.sub = 'Needed to find the core'
  }
  return v
}

/** Text rows of the detail view. */
export function detailRows(v, core, ref) {
  const rows = [
    'Core altitude ' + Math.round(core.altDeg) + '°',
    v.headingDeg === null ? 'No heading' : (v.mode === 'DEMO' ? 'Demo' : 'Your') + ' heading ' + (Math.round(v.headingDeg) % 360) + '°',
  ]
  if (v.mode !== 'DEMO') rows.push(referenceText(ref))
  return rows
}

export function referenceText(ref) {
  if (!ref.precise) return 'North unsure by ' + Math.max(1, Math.round(Math.abs(ref.ambiguousDeg || 0))) + '°'
  const c = Math.round((ref.correctionDeg || 0) * 10) / 10
  return c === 0 ? 'True north' : 'True north, ' + (c > 0 ? '+' : '') + c + '° fix'
}

/** Points of the dotted arc in degrees from twelve, from the index toward the target. */
export function arcDots(turnDeg, stepDeg, gapDeg) {
  const side = turnDeg < 0 ? -1 : 1
  const a = Math.abs(turnDeg)
  const end = a > ARC_LIMIT_DEG ? ARC_LIMIT_DEG : a - gapDeg
  const out = []
  for (let d = stepDeg; d <= end; d += stepDeg) out.push(side * d)
  return out
}

/** First instant from utc at which the Sun is 18 degrees down, to about a minute; null if none within maxHours. */
export function nextDark(utcMs, sunAltAt, maxHours) {
  const step = 15 * 60000
  const end = utcMs + (maxHours || 48) * 3600000
  if (sunAltAt(utcMs) <= DARK_SUN_ALT) return utcMs
  for (let t = utcMs; t < end; t += step) {
    if (sunAltAt(t + step) > DARK_SUN_ALT) continue
    let lo = t
    let hi = t + step
    while (hi - lo > 30000) {
      const mid = (lo + hi) / 2
      if (sunAltAt(mid) <= DARK_SUN_ALT) hi = mid
      else lo = mid
    }
    return hi
  }
  return null
}
