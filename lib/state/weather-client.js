import { getState, putClouds, shared } from './app-state.js'
import { roundedCoords, decodeHours } from '../logic/weather.js'

// Optional cloud forecast through the phone. pageThis must be a ZML BasePage instance.
// Only a position rounded to 0.1 deg is sent, and only after the user has agreed.

const REQUEST_MS = 18000
// ZML's own timeout starts after the phone answers the handshake, so with no phone it never fires.
const GIVE_UP_MS = 22000
const BACKOFF_MS = 10 * 60000

const MESSAGES = {
  no_consent: 'Weather is off',
  demo: 'No live weather in demo',
  no_site: 'Set a location first',
  phone_unreachable: 'Phone not reachable',
  offline: 'Phone is offline',
  timeout: 'Forecast timed out',
  rate_limited: 'Forecast busy, try later',
  bad_response: 'Forecast unavailable',
}

// cb(err, { hours, fetchedUtc }) is called once, later, unless cancelled.
// err = { code, message }. A good forecast is also stored with putClouds().
export function fetchClouds(pageThis, site, cb) {
  let done = false
  let timer = null

  function finish(code, value) {
    if (done) return
    done = true
    if (timer !== null) clearTimeout(timer)
    if (code) cb({ code, message: MESSAGES[code] || MESSAGES.bad_response })
    else cb(null, value)
  }
  const handle = {
    cancel() {
      done = true
      if (timer !== null) clearTimeout(timer)
    },
  }

  const s = getState()
  const at = roundedCoords(site)
  const now = Date.now()
  const blockedUntil = shared().weatherBlockedUntil || 0
  let stop = null
  if (s.demo || (site && site.source === 'demo')) stop = 'demo'
  else if (s.settings.weatherConsent !== true) stop = 'no_consent'
  else if (!at) stop = 'no_site'
  else if (now < blockedUntil && blockedUntil - now <= BACKOFF_MS) stop = 'rate_limited'
  if (stop) {
    timer = setTimeout(() => finish(stop), 0)
    return handle
  }

  timer = setTimeout(() => finish('phone_unreachable'), GIVE_UP_MS)
  let reply
  try {
    reply = Promise.resolve(pageThis.request({ method: 'clouds', params: at }, { timeout: REQUEST_MS }))
  } catch (e) {
    reply = Promise.reject(e)
  }
  reply.then(
    (r) => {
      if (done) return
      if (!r || r.ok !== 1) {
        const code = r && MESSAGES[r.e] ? r.e : 'bad_response'
        if (code === 'rate_limited') shared().weatherBlockedUntil = Date.now() + BACKOFF_MS
        finish(code)
        return
      }
      const hours = decodeHours(r)
      if (!hours.length) {
        finish('bad_response')
        return
      }
      // The user may have withdrawn consent or entered the demo while waiting.
      const after = getState()
      if (after.demo || after.settings.weatherConsent !== true) {
        finish(after.demo ? 'demo' : 'no_consent')
        return
      }
      const fetchedUtc = Date.now()
      putClouds(site, hours, fetchedUtc)
      finish(null, { hours, fetchedUtc })
    },
    () => finish('phone_unreachable'),
  )
  return handle
}
