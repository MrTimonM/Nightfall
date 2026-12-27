// Heading arithmetic, smoothing and alignment. Pure. Degrees and milliseconds.

const RAD = Math.PI / 180
// Readings further apart than this are not one continuous turn.
const GAP_MS = 1500
const TAU_MS = 200

function num(v) {
  return typeof v === 'number' && isFinite(v)
}

function wrap360(d) {
  const w = ((d % 360) + 360) % 360
  return w === 360 ? 0 : w
}

// Shortest signed turn from heading to target, -180..180. Positive means turn right.
export function turnErrorDeg(target, heading) {
  return wrap360(target - heading + 180) - 180
}

// Exponential smoothing on the unit circle, so 359 and 1 average to 0.
// push() returns the smoothed heading, or null (and forgets everything) on an unusable reading.
export function createHeadingFilter(opts) {
  const tau = (opts && opts.tauMs) || TAU_MS
  let x = 0
  let y = 0
  let last = null

  function reset() {
    last = null
  }

  function push(deg, tMs) {
    if (!num(deg) || !num(tMs)) {
      reset()
      return null
    }
    const c = Math.cos(deg * RAD)
    const s = Math.sin(deg * RAD)
    const dt = last === null ? -1 : tMs - last
    if (dt < 0 || dt > GAP_MS) {
      x = c
      y = s
    } else {
      const a = 1 - Math.exp(-dt / tau)
      x += a * (c - x)
      y += a * (s - y)
      // Opposite readings cancel out; there is no meaningful average, so take the newest.
      if (x * x + y * y < 0.01) {
        x = c
        y = s
      }
    }
    last = tMs
    return wrap360(Math.atan2(y, x) / RAD)
  }

  return { push, reset }
}

// Turns a stream of turn errors into a steady "aligned" flag and a single vibration cue.
// Aligned after staying within enterDeg for dwellMs; released beyond exitDeg. `pulse` is true once
// per alignment, and never twice within cooldownMs. The cooldown outlives reset(), so a sensor that
// drops out and returns cannot buzz repeatedly.
export function createAligner(opts) {
  const o = opts || {}
  const enterDeg = num(o.enterDeg) ? o.enterDeg : 5
  const exitDeg = num(o.exitDeg) ? o.exitDeg : 10
  const dwellMs = num(o.dwellMs) ? o.dwellMs : 600
  const cooldownMs = num(o.cooldownMs) ? o.cooldownMs : 3000
  let aligned = false
  let since = null // when the error entered the band
  let lastT = null
  let lastPulse = null

  function reset() {
    aligned = false
    since = null
    lastT = null
  }

  function update(input) {
    const t = input.tMs
    if (!input.usable || !num(input.errDeg) || !num(t)) {
      reset()
      return { aligned: false, pulse: false }
    }
    // A gap or a clock that jumps back means the earlier dwell proves nothing.
    if (lastT !== null && (t < lastT || t - lastT > GAP_MS)) reset()
    if (lastPulse !== null && t < lastPulse) lastPulse = null
    lastT = t

    const e = Math.abs(input.errDeg)
    let pulse = false
    if (aligned) {
      if (e > exitDeg) {
        aligned = false
        since = null
      }
    } else if (e > enterDeg) {
      since = null
    } else {
      if (since === null) since = t
      if (t - since >= dwellMs) {
        aligned = true
        if (lastPulse === null || t - lastPulse >= cooldownMs) {
          lastPulse = t
          pulse = true
        }
      }
    }
    return { aligned, pulse }
  }

  return { update, reset }
}
