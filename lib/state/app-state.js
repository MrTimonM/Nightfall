import { LocalStorage } from '@zos/storage'
import { deviceOffsetMin, nowUtc as realNow } from '../device/clock.js'
import { isValidZone } from '../time/zones.js'
import { cloudKey, isFresh, encodeHours, decodeHours } from '../logic/weather.js'
import { PRESETS } from './presets.js'

// State shared by all pages. Settings, site, demo flag and forecasts are written to LocalStorage as
// JSON; the working copy lives in the app's globalData because each page is a separate bundle.

export { PRESETS }

const K_SETTINGS = 'nf.settings'
const K_SITE = 'nf.site'
const K_RECENT = 'nf.recent'
const K_DEMO = 'nf.demo'
const K_CLOUDS = 'nf.clouds'
const MAX_FORECASTS = 3
const MAX_RECENT = 5
const MAX_CACHED = 60

// Demo: a fixed site at a favourable instant, 2027-06-15 00:00 in Dhaka.
const DEMO_START = Date.UTC(2027, 5, 14, 18, 0)

const DEFAULTS = { red: false, haptics: true, weatherConsent: null, compassRef: 'auto', h12: false }
const bool = (v) => v === true || v === false
const VALID = {
  red: bool,
  haptics: bool,
  h12: bool,
  weatherConsent: (v) => v === null || bool(v),
  compassRef: (v) => v === 'auto' || v === 'magnetic' || v === 'true',
}
const SOURCES = ['gps', 'manual', 'city', 'preset', 'demo']

const local = { cache: {} } // used only if the app object is not reachable

// The app's globalData: lives until the app closes and is the same object on every page.
export function shared() {
  try {
    const app = getApp()
    const g = (app && app._options && app._options.globalData) || (app && app.globalData)
    if (g && typeof g === 'object') return g
  } catch (e) {}
  return local
}

let store = null

function readJson(key) {
  try {
    if (!store) store = new LocalStorage()
    const v = store.getItem(key)
    return typeof v === 'string' && v ? JSON.parse(v) : null
  } catch (e) {
    return null
  }
}

function writeJson(key, value) {
  try {
    if (!store) store = new LocalStorage()
    if (value === null) store.removeItem(key)
    else store.setItem(key, JSON.stringify(value))
  } catch (e) {}
}

function cleanSettings(from, base) {
  const out = {}
  const src = from && typeof from === 'object' ? from : {}
  for (const k in DEFAULTS) {
    out[k] = Object.prototype.hasOwnProperty.call(src, k) && VALID[k](src[k]) ? src[k] : base[k]
  }
  return out
}

function inRange(v, max) {
  return typeof v === 'number' && isFinite(v) && Math.abs(v) <= max
}

// A checked copy, or null if the site cannot be used.
function cleanSite(s) {
  if (!s || typeof s !== 'object' || !inRange(s.lat, 90) || !inRange(s.lon, 180)) return null
  if (!isValidZone(s.zone) || SOURCES.indexOf(s.source) < 0) return null
  const z = s.zone
  const zone = z.kind === 'rule'
    ? { kind: 'rule', stdMin: z.stdMin, rule: z.rule }
    : { kind: z.kind, offsetMin: z.offsetMin }
  if (z.kind === 'table') zone.moves = z.moves.slice()
  if (z.kind === 'rule' && typeof z.abbr === 'string') zone.abbr = z.abbr
  return {
    id: typeof s.id === 'string' && s.id ? s.id : s.source,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 24) : 'My location',
    lat: s.lat,
    lon: s.lon,
    source: s.source,
    zone,
    fixUtc: typeof s.fixUtc === 'number' && isFinite(s.fixUtc) ? s.fixUtc : null,
  }
}

function state() {
  const g = shared()
  if (!g.state) {
    g.state = {
      settings: cleanSettings(readJson(K_SETTINGS), DEFAULTS),
      site: cleanSite(readJson(K_SITE)),
      recent: cleanRecent(readJson(K_RECENT)),
      demo: readJson(K_DEMO) === true,
      demoFrom: realNow(), // real instant at which the demo clock read DEMO_START
      clouds: cleanClouds(readJson(K_CLOUDS)),
    }
  }
  return g.state
}

function dropMemo() {
  shared().cache = {}
}

// A 'device' zone always means the offset the watch has now.
function liveSite(site) {
  if (!site || site.zone.kind !== 'device') return site
  return Object.assign({}, site, { zone: { kind: 'device', offsetMin: deviceOffsetMin() } })
}

export function getState() {
  const s = state()
  return { site: liveSite(s.site), settings: Object.assign({}, s.settings), demo: s.demo }
}

// Unknown keys and invalid values are ignored. Withdrawing weather consent deletes stored forecasts.
export function saveSettings(patch) {
  const s = state()
  s.settings = cleanSettings(patch, s.settings)
  writeJson(K_SETTINGS, s.settings)
  if (s.settings.weatherConsent !== true && s.clouds.length) {
    s.clouds = []
    writeJson(K_CLOUDS, null)
    dropMemo()
  }
}

function cleanRecent(list) {
  return (Array.isArray(list) ? list : []).map(cleanSite).filter((s) => s).slice(0, MAX_RECENT)
}

// Places the user searched for or typed, newest first.
export function recentSites() {
  return state().recent.slice()
}

export function clearRecent() {
  state().recent = []
  writeJson(K_RECENT, null)
}

function remember(site) {
  if (site.source !== 'city' && site.source !== 'manual') return
  const s = state()
  s.recent = [site].concat(s.recent.filter((r) => r.id !== site.id)).slice(0, MAX_RECENT)
  writeJson(K_RECENT, s.recent)
}

// Returns false, changing nothing, if the site is not valid. null forgets the saved site.
export function setSite(site) {
  const next = site === null ? null : cleanSite(site)
  if (site !== null && !next) return false
  state().site = next
  writeJson(K_SITE, next)
  if (next) remember(next)
  dropMemo()
  return true
}

// Turning the demo on restarts its clock at midnight.
export function setDemo(on) {
  const s = state()
  s.demo = on === true
  s.demoFrom = realNow()
  writeJson(K_DEMO, s.demo ? true : null)
  dropMemo()
}

// Forgets forecasts and calculations. Keeps settings and the saved site.
export function clearCache() {
  state().clouds = []
  writeJson(K_CLOUDS, null)
  dropMemo()
}

function demoSite() {
  return {
    id: 'demo', name: 'Dhaka', lat: 23.8103, lon: 90.4125, source: 'demo',
    zone: { kind: 'fixed', offsetMin: 360 }, fixUtc: null,
  }
}

// What a page should show now. In demo mode the site and clock are simulated.
export function context() {
  const s = state()
  const settings = Object.assign({}, s.settings)
  if (s.demo) {
    const site = demoSite()
    const from = s.demoFrom
    return { site, zone: site.zone, demo: true, settings, nowUtc: () => DEMO_START + Math.max(0, realNow() - from) }
  }
  const site = liveSite(s.site)
  const zone = site ? site.zone : { kind: 'device', offsetMin: deviceOffsetMin() }
  return { site, zone, demo: false, settings, nowUtc: realNow }
}

// Stored forecasts: [{ k: site key, f: fetchedUtc, b: first hour, c: [cloud percent] }], newest first.
function cleanClouds(list) {
  if (!Array.isArray(list)) return []
  return list.filter((e) => e && typeof e.k === 'string' && e.k && inRange(e.f, 1e14) && decodeHours(e).length > 0)
    .slice(0, MAX_FORECASTS)
}

// Fresh forecast for this site, or null. Never in demo mode, never without consent.
export function getClouds(site, nowUtc) {
  const s = state()
  if (s.demo || s.settings.weatherConsent !== true) return null
  const key = cloudKey(site)
  for (let i = 0; i < s.clouds.length; i++) {
    if (s.clouds[i].k !== key) continue
    const entry = { key, hours: decodeHours(s.clouds[i]), fetchedUtc: s.clouds[i].f }
    return isFresh(entry, nowUtc, site) ? entry : null
  }
  return null
}

export function putClouds(site, hours, fetchedUtc) {
  const s = state()
  const key = cloudKey(site)
  const packed = encodeHours(hours)
  if (s.demo || s.settings.weatherConsent !== true || !key || !packed || !inRange(fetchedUtc, 1e14)) return
  s.clouds = [{ k: key, f: fetchedUtc, b: packed.b, c: packed.c }]
    .concat(s.clouds.filter((e) => e.k !== key)).slice(0, MAX_FORECASTS)
  writeJson(K_CLOUDS, s.clouds)
}

// Result of producer(), remembered until the app closes, the site or demo mode changes, or clearCache().
// Put everything the result depends on in the key (for forecasts, include fetchedUtc).
export function cached(key, producer) {
  const g = shared()
  if (!g.cache || typeof g.cache !== 'object') g.cache = {}
  const hit = Object.prototype.hasOwnProperty.call(g.cache, key)
  if (hit) return g.cache[key]
  const value = producer()
  if (value === undefined) return value
  if (Object.keys(g.cache).length >= MAX_CACHED) g.cache = {}
  g.cache[key] = value
  return value
}
