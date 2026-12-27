import { BasePage } from '@zeppos/zml/base-page'
import { context, getState, setSite, setDemo, recentSites, clearRecent, PRESETS } from '../lib/state/app-state.js'
import { searchPlaces } from '../lib/state/place-client.js'
import { requestFix } from '../lib/device/location.js'
import { askText, closeKeyboard } from '../lib/device/keyboard.js'
import { deviceOffsetMin, nowUtc } from '../lib/device/clock.js'
import { zoneLabel } from '../lib/time/zones.js'
import { parseCoords, looksNumeric, guessOffset } from '../lib/logic/places.js'
import { coordText, fieldText, stepOffset, ageText } from '../lib/logic/tonight-model.js'
import { createScene, toTop, ROW_X, ROW_W } from '../lib/ui/tonight-scene.js'
import { createList } from '../lib/ui/list.js'
import { drawBusy } from '../lib/ui/busy.js'
import { setText } from '../lib/ui/kit.js'
import { goBack, goHome, readParams } from '../lib/ui/tonight-nav.js'

const GPS_TIMEOUT = 60000
const FOUND_MS = 1200
const HOW = 'Type latitude, then longitude, like 23.81, 90.41. South and west are negative.'

let page = null
let params = {}
let list = null
let scene = null
let task = null // running GPS fix or city search
let busy = null
let timer = null
let paused = false
let message = '' // result of the last attempt, shown on the list
let query = '' // last city typed
let edit = null // { id, name, source, lat, lon, offset } while confirming coordinates

function stopTask() {
  if (timer !== null) clearTimeout(timer)
  timer = null
  if (busy) busy.stop()
  busy = null
  const t = task
  task = null
  if (t && t.cancel) t.cancel()
}

function clear() {
  stopTask()
  if (scene) {
    scene.clear()
    scene = null
    toTop()
  }
}

function newScene() {
  clear()
  list.clear()
  scene = createScene(context().settings.red)
  return scene
}

function choose(site) {
  if (!setSite(site)) return false
  setDemo(false)
  return true
}

function use(site) {
  if (choose(site)) goBack()
}

function zoneNote(site, utc) {
  const kind = site.source === 'manual' ? 'manual offset' : site.zone.kind === 'device' ? 'watch time zone' : 'local time'
  return zoneLabel(site.zone, utc) + ' · ' + kind
}

function wait(icon, title, hint) {
  const s = newScene()
  busy = drawBusy(s, {
    icon, title, hint, demo: getState().demo,
    onCancel: () => {
      message = ''
      drawList()
    },
  })
}

// ---- GPS ----

function startGps() {
  message = ''
  wait('ic_pin', 'Finding you', 'Best under open sky')
  const began = Date.now()
  const mine = (task = { cancel() {} })
  const fail = (text) => {
    if (!page || task !== mine) return
    message = text
    drawList()
  }
  const req = requestFix({
    timeoutMs: GPS_TIMEOUT,
    onFix: (p) => {
      if (!page || task !== mine) return
      const site = {
        id: 'gps', name: 'My location', lat: p.lat, lon: p.lon, source: 'gps',
        zone: { kind: 'device', offsetMin: deviceOffsetMin() }, fixUtc: p.utc,
      }
      if (!choose(site)) return fail('That GPS fix was not usable. Try again.')
      task = null // done: nothing left to cancel
      if (timer !== null) clearTimeout(timer)
      busy.done('Found you', coordText(site))
      timer = setTimeout(goBack, FOUND_MS)
    },
    onFail: (reason) => fail(failText(reason)),
  })
  if (task !== mine) return
  if (req) mine.cancel = () => req.cancel()
  const tick = () => {
    const sec = Math.round((Date.now() - began) / 1000)
    if (sec) busy.status(sec + ' s')
    timer = setTimeout(tick, 1000)
  }
  if (timer === null) tick()
}

function failText(reason) {
  if (/denied|permission/i.test(String(reason))) return 'GPS is not allowed. Search a city or type coordinates.'
  if (/unavail|missing|support/i.test(String(reason))) return 'No GPS here. Search a city or type coordinates.'
  return 'No GPS fix. Try outdoors, or search a city.'
}

// ---- Typing ----

function noKeyboard() {
  message = 'The keyboard could not open. Try again.'
  drawList()
}

function askCity() {
  askText({ text: query, onText: onCity, onFail: noKeyboard })
}

function onCity(text) {
  if (!page) return
  if (looksNumeric(text)) return onCoords(text)
  query = text.slice(0, 60)
  message = ''
  if (query.length < 2) {
    message = 'Type at least two letters.'
    return drawList()
  }
  wait('ic_search', 'Searching', '“' + query + '”')
  const mine = (task = searchPlaces(page, query, (err, places) => {
    if (!page || task !== mine) return
    task = null
    if (err) {
      message = err
      drawList()
    } else drawResults(places)
  }))
}

function askCoords() {
  const site = edit
  askText({ numeric: true, text: site ? site.lat + ', ' + site.lon : '', onText: onCoords, onFail: noKeyboard })
}

function onCoords(text) {
  if (!page) return
  const at = parseCoords(text)
  if (!at) {
    edit = null
    message = HOW
    return drawList()
  }
  message = ''
  confirm({ id: 'at-' + at.lat + ',' + at.lon, name: 'My coordinates', source: 'manual', lat: at.lat, lon: at.lon })
}

function confirm(place) {
  edit = Object.assign({ offset: guessOffset(place.lon, deviceOffsetMin()) }, place)
  drawEditor()
}

// ---- Screens ----

function show(title, rows, onBack) {
  clear()
  list.show({ title, demo: getState().demo, red: context().settings.red, rows, onBack })
}

function drawList() {
  edit = null
  const { site, demo } = getState()
  const now = nowUtc()
  const rows = []
  if (demo) rows.push({ note: 'Demo uses Dhaka. Choosing a place here ends the demo.', color: 'core' })
  if (site) {
    const lines = [coordText(site), zoneNote(site, now)]
    if (site.fixUtc) lines.push('GPS fix ' + ageText(site.fixUtc, now))
    rows.push({ site: site.name, lines })
  }
  if (message) rows.push({ note: message, size: 26, color: 'accent' })
  const gps = { button: site && site.source === 'gps' ? 'Refresh GPS' : 'Use GPS', primary: true, onClick: startGps }
  const typed = [
    { icon: 'ic_search', label: 'Search city', sub: 'Through your phone', onClick: askCity },
    { icon: 'ic_coords', label: 'Coordinates', sub: 'Type them in', onClick: askCoords },
  ]
  // "Choose a place" on first run starts with typing.
  rows.push(...(params.list ? typed.concat(gps) : [gps].concat(typed)))

  const places = (title, sites) => {
    rows.push({ note: title, size: 26, color: 'accent' })
    for (const p of sites) {
      const row = {
        label: p.name, sub: p.source === 'manual' ? coordText(p) : zoneLabel(p.zone, now),
        onClick: () => use(p),
      }
      if (site && site.id === p.id) Object.assign(row, { value: 'In use', valueW: 90 })
      rows.push(row)
    }
  }
  const recent = recentSites()
  if (recent.length) {
    places('Recent', recent)
    rows.push({
      button: 'Clear recent',
      onClick: () => {
        clearRecent()
        drawList()
      },
    })
  }
  places('Examples', PRESETS)
  rows.push({ button: 'Tonight', onClick: goHome })
  show('Location', rows, goBack)
}

function drawResults(places) {
  const rows = places.map((p) => ({
    icon: 'ic_pin', label: p.name, sub: p.region || coordText(p),
    onClick: () => {
      const site = { id: p.id, name: p.name, source: 'city', lat: p.lat, lon: p.lon, zone: p.zone, fixUtc: null }
      // Without a known time zone the user confirms the offset.
      if (!p.zone || !choose(site)) confirm({ id: p.id, name: p.name, source: 'manual', lat: p.lat, lon: p.lon })
      else goBack()
    },
  }))
  if (!rows.length) rows.push({ note: 'Nothing found for “' + query + '”. Check the spelling.', size: 26 })
  rows.push({ button: 'Search again', onClick: askCity })
  rows.push({ note: 'Search by Open-Meteo.com, place data by GeoNames', size: 23 })
  show('Places', rows, drawList)
}

function drawEditor() {
  const s = newScene()
  let y = s.header('Coordinates', getState().demo, drawList)
  s.button({ x: ROW_X, y, w: ROW_W, h: 76, size: 29, text: coordText(edit), onClick: askCoords })
  y += 84
  s.label({ y, h: 34, text: 'Time zone there', size: 24, color: s.t.muted })
  y += 38
  const value = s.label({ x: ROW_X + 90, y, w: ROW_W - 180, h: 76, text: fieldText('offset', edit.offset), size: 36 })
  const add = (d) => () => {
    edit.offset = stepOffset(edit.offset, d)
    setText(value, fieldText('offset', edit.offset))
  }
  s.button({ x: ROW_X, y, w: 84, h: 76, size: 44, text: '−', onClick: add(-1) })
  s.button({ x: ROW_X + ROW_W - 84, y, w: 84, h: 76, size: 44, text: '+', onClick: add(1) })
  s.button({
    x: 110, y: y + 92, w: 260, h: 72, primary: true, text: 'Save',
    onClick: () => {
      const { id, name, source, lat, lon, offset } = edit
      use({ id, name, source, lat, lon, zone: { kind: 'fixed', offsetMin: offset }, fixUtc: null })
    },
  })
}

Page(
  BasePage({
    onInit(p) {
      params = readParams(p)
    },
    build() {
      page = this
      list = createList()
      edit = null
      message = query = ''
      paused = false
      if (params.gps) startGps()
      else drawList()
    },
    onPause() {
      // GPS must not run behind another screen. A finished fix is already saved.
      if (!busy) return
      message = task ? 'Search stopped' : 'Location updated'
      paused = true
      stopTask()
    },
    onResume() {
      if (!page || !paused) return
      paused = false
      drawList()
    },
    onDestroy() {
      closeKeyboard()
      stopTask()
      page = list = scene = edit = null
    },
  }),
)
