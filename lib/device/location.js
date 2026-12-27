import { Geolocation } from '@zos/sensor'
import { isAbsent } from './sensor-check.js'

// One GPS fix, then off. Never logs a position.
// onFail reasons: 'unavailable' (no GPS), 'denied' (location turned off for the app), 'timeout'.

const POLL_MS = 1000

function coord(v, max) {
  return typeof v === 'number' && isFinite(v) && Math.abs(v) <= max
}

// The documents do not say that decimal degrees are signed. The direction letter settles it.
function signed(v, dms, negative) {
  if (!(v > 0)) return v
  try {
    const d = dms()
    if (d && d.direction === negative) return -v
  } catch (e) {}
  return v
}

export function requestFix(opts) {
  const o = opts || {}
  const timeoutMs = o.timeoutMs > 0 ? o.timeoutMs : 60000
  let geo = null
  let poll = null
  let limit = null
  let done = false

  function release() {
    done = true
    if (poll !== null) clearInterval(poll)
    if (limit !== null) clearTimeout(limit)
    poll = limit = null
    if (!geo) return
    const g = geo
    geo = null
    try {
      g.offChange(check)
    } catch (e) {}
    try {
      g.stop()
    } catch (e) {}
  }

  function fail(reason) {
    if (done) return
    release()
    if (typeof o.onFail === 'function') o.onFail(reason)
  }

  function check() {
    if (done) return
    let lat
    let lon
    try {
      if (geo.getStatus() !== 'A') return
      lat = signed(geo.getLatitude({ format: 'DD' }), () => geo.getLatitude({ format: 'DMS' }), 'S')
      lon = signed(geo.getLongitude({ format: 'DD' }), () => geo.getLongitude({ format: 'DMS' }), 'W')
    } catch (e) {
      return
    }
    // Exactly 0,0 is what an empty fix looks like.
    if (!coord(lat, 90) || !coord(lon, 180) || (lat === 0 && lon === 0)) return
    release()
    if (typeof o.onFix === 'function') o.onFix({ lat, lon, utc: Date.now() })
  }

  // Failures known at once are still reported after this function returns, so the caller already
  // holds the handle.
  function failSoon(reason) {
    limit = setTimeout(() => fail(reason), 0)
  }

  try {
    if (!isAbsent(Geolocation)) geo = new Geolocation()
  } catch (e) {
    geo = null
  }
  if (!geo) {
    failSoon('unavailable')
  } else {
    let enabled = true
    try {
      enabled = typeof geo.getEnabled !== 'function' || geo.getEnabled() !== false
    } catch (e) {}
    if (!enabled) {
      failSoon('denied')
    } else {
      limit = setTimeout(() => fail('timeout'), timeoutMs)
      poll = setInterval(check, POLL_MS)
      const g = geo
      try {
        g.onChange(check)
        g.start()
        if (done) g.stop() // the fix arrived while starting
      } catch (e) {
        if (!done) {
          clearTimeout(limit)
          failSoon('unavailable')
        }
      }
    }
  }

  return {
    cancel() {
      if (!done) release()
    },
  }
}
