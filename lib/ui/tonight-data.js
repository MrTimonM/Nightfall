// Night results shared by Tonight, Outlook, Moon and Why, memoised for one app run.
import { observingNight, analyseNight, tonight } from '../astro/night.js'
import { getClouds, cached } from '../state/app-state.js'

const STEP = 10 * 60000

export function siteKey(ctx) {
  const s = ctx.site
  return [s.id, s.lat, s.lon, JSON.stringify(ctx.zone), ctx.demo ? 'demo' : ''].join('|')
}

export function wantsWeather(ctx) {
  return !!ctx.site && !ctx.demo && ctx.settings.weatherConsent === true
}

/** Stored forecast, or null when the user has not agreed or nothing usable is stored. */
export function cloudsFor(ctx) {
  return wantsWeather(ctx) ? getClouds(ctx.site, ctx.nowUtc()) : null
}

function options(entry) {
  return entry ? { clouds: entry.hours } : {}
}

export function tonightResult(ctx, entry) {
  const now = ctx.nowUtc()
  const key = ['tonight', siteKey(ctx), Math.floor(now / STEP), entry ? entry.fetchedUtc : 0].join('|')
  return cached(key, () => tonight(now, ctx.site, options(entry)))
}

export function nightResult(ctx, night, entry) {
  // The night in progress prefers what is still ahead, exactly as Tonight does.
  const now = ctx.nowUtc()
  const running = now >= night.startUtc && now < night.endUtc
  const key = ['night', siteKey(ctx), night.dateKey, running ? Math.floor(now / STEP) : 0, entry ? entry.fetchedUtc : 0].join('|')
  return cached(key, () => analyseNight(night, ctx.site, running ? { ...options(entry), fromUtc: now } : options(entry)))
}

export function currentNight(ctx, utc) {
  return observingNight(utc === undefined ? ctx.nowUtc() : utc, ctx.zone)
}
