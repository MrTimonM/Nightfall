import { BasePage } from '@zeppos/zml/base-page'
import { onGesture, offGesture, GESTURE_UP } from '@zos/interaction'
import { context, setDemo, cached } from '../lib/state/app-state.js'
import { fetchClouds } from '../lib/state/weather-client.js'
import { coreAt } from '../lib/astro/index.js'
import { addNights, createWindowSearch, nextCoreRise } from '../lib/astro/night.js'
import { tonightView, runSearch } from '../lib/logic/tonight-model.js'
import { createScene, onTap, passTouch, textWidth, align, W, H, ROUND } from '../lib/ui/tonight-scene.js'
import { background, setText } from '../lib/ui/kit.js'
import { go, arrived } from '../lib/ui/tonight-nav.js'
import { tonightResult, cloudsFor, wantsWeather, siteKey } from '../lib/ui/tonight-data.js'

const SEARCH_LIMIT = 400 // nights
const TICK = 30000
const RETRY = 10 * 60000

// Vertical layout in design units. Rectangular screens have 74 more to share.
const L = ROUND
  ? { sky: -14, title: 52, time: 224, sub: 289, place: 323, pill: 366, pillW: 264, pillH: 62, more: 432 }
  : { sky: 0, title: 46, time: 270, sub: 340, place: 380, pill: 430, pillW: 330, pillH: 70, more: 506 }

let page = null
let scene = null
let timers = []
let job = null // running "Next window" search
let ready = false // first calculation done
let hold = false // keep 'None found' on screen until the user acts
let shown = '' // what is painted, to skip needless repaints
let request = null // weather request in flight
let failedAt = 0

function later(fn, ms) {
  const id = setTimeout(() => {
    timers = timers.filter((x) => x !== id)
    if (page) fn()
  }, ms)
  timers.push(id)
  return id
}

function stopSearch() {
  if (job) job.cancel(clearTimeout)
  job = null
}

// The result of a finished search survives a visit to Preview.
function found(ctx) {
  const box = cached('tonight-found', () => ({ key: '', result: null }))
  return box.key === siteKey(ctx) && box.result && box.result.window.endUtc > ctx.nowUtc() ? box.result : null
}

function keepFound(ctx, result) {
  const box = cached('tonight-found', () => ({ key: '', result: null }))
  box.key = siteKey(ctx)
  box.result = result
}

function shell(ctx, title, lift = 0) {
  if (scene) scene.clear()
  const s = (scene = createScene(ctx.settings.red))
  s.keep(background(s.t))
  s.image('sky_header', { x: 0, y: L.sky - lift })
  const w = textWidth(title, 32)
  const x = Math.round((W - w - 50) / 2)
  s.image('crescent', { x, y: L.title + 2 })
  s.label({ x: x + 50, y: L.title, w: w + 8, h: 44, text: title, size: 32, align: align.LEFT })
  if (ctx.demo) s.label({ y: L.title - 26, h: 28, text: 'DEMO', size: 22, color: s.t.core })
  return s
}

function firstRun(ctx) {
  const s = shell(ctx, 'Tonight', ROUND ? 62 : 40)
  const top = ROUND ? 142 : 200
  const x = ROUND ? 86 : 60
  s.label({ y: top, h: 50, text: 'Where are you?', size: 38 })
  s.button({ x, y: top + 62, w: W - 2 * x, h: 70, primary: true, text: 'Use GPS', onClick: () => go('page/location', { gps: true }) })
  s.button({ x, y: top + 142, w: W - 2 * x, h: 70, text: 'Choose a place', onClick: () => go('page/location', { list: true }) })
  s.button({
    x: x + 40, y: top + 222, w: W - 2 * x - 80, h: 70, text: 'Try demo',
    onClick: () => {
      setDemo(true)
      refresh()
    },
  })
}

function model(ctx) {
  const now = ctx.nowUtc()
  const entry = cloudsFor(ctx)
  let result = tonightResult(ctx, entry).result
  const hit = result.window ? null : found(ctx)
  if (hit) result = hit
  const altDeg = coreAt(now, ctx.site).altDeg
  const view = tonightView({
    result,
    zone: ctx.zone,
    siteName: ctx.site.name,
    h12: ctx.settings.h12,
    nowUtc: now,
    coreAltDeg: altDeg,
    nextRiseUtc: result.window && altDeg <= 0 ? nextCoreRise(now, ctx.site) : null,
    found: !!hit,
  })
  return { view, result }
}

function act(ctx, pill, result) {
  if (pill.action === 'find') go('page/finder')
  else if (pill.action === 'preview') go('page/preview', { utc: pill.utc })
  else search(ctx, result)
}

function paint(ctx, m) {
  const v = m.view
  const s = shell(ctx, v.title)
  const preview = v.previewUtc ? () => go('page/preview', { utc: v.previewUtc }) : () => go('page/why')
  const main = s.fitted({ y: L.time, h: 66, text: v.headline, size: v.previewUtc ? 62 : 48, min: 30 })
  const sub = s.fitted({ y: L.sub, h: 36, text: v.sub, size: 28, color: s.t.muted })
  onTap(main, preview)
  onTap(sub, preview)
  const place = s.fitted({ y: L.place, h: 34, text: v.place, size: 25, color: s.t.accent })
  onTap(place, () => go('page/location'))

  const x = (W - L.pillW) / 2
  const arrow = v.pill.action === 'find'
  s.button({
    x, y: L.pill, w: L.pillW, h: L.pillH, primary: true, size: 32,
    text: arrow ? '' : v.pill.label,
    onClick: () => act(ctx, v.pill, m.result),
  })
  if (arrow) {
    // Text and arrow are centred together, whatever the system font.
    const w = textWidth(v.pill.label, 32)
    const left = Math.round((W - w - 14 - 34) / 2)
    passTouch(s.label({ x: left, y: L.pill, w: w + 6, h: L.pillH, text: v.pill.label, size: 32, color: s.t.onAccent, align: align.LEFT }))
    passTouch(s.image('nav_small', { x: left + w + 14, y: L.pill + (L.pillH - 34) / 2 }))
  }
  onTap(s.label({ y: L.more, h: H - L.more - 4, text: 'More', size: 25, color: s.t.muted }), more)
}

function more() {
  go('page/more')
}

/** Search forward a few nights per tick. Cancel is the same button. */
function search(ctx, result) {
  stopSearch()
  const s = shell(ctx, 'Next window')
  s.fitted({ y: L.time, h: 66, text: 'Searching…', size: 48 })
  const sub = s.fitted({ y: L.sub, h: 36, text: 'Night 0 of ' + SEARCH_LIMIT, size: 28, color: s.t.muted })
  s.fitted({ y: L.place, h: 34, text: ctx.site.name, size: 25, color: s.t.accent })
  const x = (W - L.pillW) / 2
  s.button({
    x, y: L.pill, w: L.pillW, h: L.pillH, size: 30, text: 'Cancel',
    onClick: () => {
      stopSearch()
      refresh()
    },
  })
  job = runSearch({
    search: createWindowSearch(addNights(result.night, 1, ctx.zone), ctx.site, { maxNights: SEARCH_LIMIT }),
    limit: SEARCH_LIMIT,
    batch: 2,
    later,
    onProgress: (n) => setText(sub, 'Night ' + n + ' of ' + SEARCH_LIMIT),
    onDone: (hit, searched) => {
      job = null
      if (hit && hit.window) {
        keepFound(ctx, hit)
        refresh()
        return
      }
      noneFound(ctx, searched)
    },
  })
  shown = ''
}

/** searched is 0 where the core never gets 10 degrees up, so no night was tried. */
function noneFound(ctx, searched) {
  hold = true
  const s = shell(ctx, 'Next window')
  s.fitted({ y: L.time, h: 66, text: searched ? 'None found' : 'Core stays low', size: 48 })
  const sub = searched ? 'Checked ' + searched + ' nights' : 'Never 10° up at this place'
  s.fitted({ y: L.sub, h: 36, text: sub, size: 28, color: s.t.muted })
  s.fitted({ y: L.place, h: 34, text: ctx.site.name, size: 25, color: s.t.accent })
  s.button({
    x: (W - L.pillW) / 2, y: L.pill, w: L.pillW, h: L.pillH, size: 30, primary: true, text: 'Change place',
    onClick: () => go('page/location', { list: true }),
  })
  onTap(s.label({ y: L.more, h: H - L.more - 4, text: 'More', size: 25, color: s.t.muted }), more)
}

/** Compare with what is on screen and repaint only when something changed. */
function refresh() {
  if (!page) return
  ready = true
  hold = false
  const ctx = context()
  if (!ctx.site) {
    firstRun(ctx)
    shown = 'first-run'
    return
  }
  const m = model(ctx)
  const key = JSON.stringify([m.view, ctx.settings.red, ctx.demo])
  if (key !== shown) {
    paint(ctx, m)
    shown = key
  }
  updateWeather(ctx)
}

/** One request per visit and per stale forecast. Astronomy is already on screen. */
function updateWeather(ctx) {
  if (request || !wantsWeather(ctx) || cloudsFor(ctx)) return
  if (failedAt && Date.now() - failedAt < RETRY) return
  request = fetchClouds(page, ctx.site, (err) => {
    request = null
    if (err) failedAt = Date.now()
    else if (page && !job) refresh() // fetchClouds has stored the forecast
  })
}

function tick() {
  if (!job && !hold) refresh()
  later(tick, TICK)
}

function gestures() {
  onGesture({
    callback: (g) => {
      if (g !== GESTURE_UP) return false
      more()
      return true
    },
  })
}

Page(
  BasePage({
    build() {
      page = this
      arrived()
      const ctx = context()
      // Artwork first, then the calculation, so launch never shows a blank screen.
      if (ctx.site) shell(ctx, 'Tonight')
      gestures()
      later(refresh, 1)
      later(tick, TICK)
    },
    onResume() {
      if (!page || !ready) return
      arrived()
      gestures()
      if (!job) refresh()
    },
    onPause() {
      offGesture()
    },
    onDestroy() {
      stopSearch()
      if (request) request.cancel()
      request = null
      for (const id of timers) clearTimeout(id)
      timers = []
      offGesture()
      page = null
      scene = null
      ready = hold = false
      shown = ''
    },
  }),
)
