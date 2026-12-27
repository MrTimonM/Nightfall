import { context, getState, setSite, setDemo, PRESETS } from '../lib/state/app-state.js'
import { requestFix } from '../lib/device/location.js'
import { deviceOffsetMin, nowUtc } from '../lib/device/clock.js'
import { zoneLabel } from '../lib/time/zones.js'
import { coordText, fieldText, stepField, ageText, FIELDS } from '../lib/logic/tonight-model.js'
import { createScene, toTop, ROW_X, ROW_W, ROUND } from '../lib/ui/tonight-scene.js'
import { setText } from '../lib/ui/kit.js'
import { goBack, goHome, readParams } from '../lib/ui/tonight-nav.js'

const GPS_TIMEOUT = 60000

let scene = null
let params = {}
let fix = null // running GPS request
let ticker = null
let message = '' // result of the last GPS attempt
let edit = null // { lat, lon, offset, coarse } while entering coordinates

function stopGps() {
  if (ticker) clearTimeout(ticker)
  ticker = null
  const f = fix
  fix = null
  if (f && f.cancel) f.cancel()
}

function choose(site) {
  stopGps()
  if (!setSite(site)) return false
  setDemo(false)
  return true
}

function zoneNote(site, utc) {
  const kind = site.source === 'manual' ? 'manual offset' : site.zone.kind === 'device' ? 'watch time zone' : 'local time'
  return zoneLabel(site.zone, utc) + ' · ' + kind
}

function redraw() {
  if (scene) scene.clear()
  scene = createScene(context().settings.red)
  if (edit) drawEditor(scene)
  else drawList(scene)
}

function startGps() {
  if (fix) return
  message = ''
  const began = Date.now()
  let finished = false
  const end = (text) => {
    finished = true
    stopGps()
    if (!scene) return
    message = text
    redraw()
  }
  fix = { cancel() {} }
  const req = requestFix({
    timeoutMs: GPS_TIMEOUT,
    onFix: (p) => {
      if (finished || !scene) return
      const ok = choose({
        id: 'gps', name: 'My location', lat: p.lat, lon: p.lon, source: 'gps',
        zone: { kind: 'device', offsetMin: deviceOffsetMin() }, fixUtc: p.utc,
      })
      end(ok ? 'Location updated' : 'That GPS fix was not usable. Try again.')
    },
    onFail: (reason) => {
      if (!finished) end(failText(reason))
    },
  })
  if (finished) return
  fix = req || fix
  redraw()
  toTop()
  const tick = () => {
    const s = Math.round((Date.now() - began) / 1000)
    if (scene && scene.status) setText(scene.status, 'Searching… ' + s + ' s of ' + GPS_TIMEOUT / 1000)
    ticker = setTimeout(tick, 1000)
  }
  tick()
}

function failText(reason) {
  if (/denied|permission/i.test(String(reason))) return 'GPS is not allowed. Choose a place below.'
  if (/unavail|missing|support/i.test(String(reason))) return 'No GPS here. Choose a place below.'
  return 'No GPS fix. Try outdoors, or choose a place.'
}

function drawList(s) {
  const state = getState()
  const site = state.site
  const now = nowUtc()
  let y = s.header('Location', state.demo, goBack)
  if (state.demo) y = s.paragraph({ y, text: 'Demo uses Dhaka. Choosing a place here ends the demo.', size: 24, w: 350, color: s.t.core }) + 12
  if (site) {
    s.fitted({ y, h: 48, text: site.name, size: 38 })
    s.label({ y: y + 48, h: 34, text: coordText(site), size: 25, color: s.t.muted })
    s.label({ y: y + 82, h: 34, text: zoneNote(site, now), size: 25, color: s.t.muted })
    y += 118
    if (site.fixUtc) {
      s.label({ y, h: 34, text: 'GPS fix ' + ageText(site.fixUtc, now), size: 25, color: s.t.muted })
      y += 36
    }
    y += 10
  } else if (!params.list) {
    s.label({ y, h: 48, text: 'Not set', size: 38 })
    y += 60
  }

  const sources = () => {
    if (fix) {
      s.status = s.label({ y, h: 40, text: 'Searching…', size: 27, color: s.t.accent })
      y += 46
      s.button({
        x: 100, y, w: 280, h: 70, text: 'Cancel',
        onClick: () => {
          stopGps()
          message = 'GPS search cancelled'
          redraw()
        },
      })
    } else {
      if (message) y = s.paragraph({ y, text: message, size: 26, w: 360, color: s.t.accent }) + 10
      s.button({
        x: 100, y, w: 280, h: 70, primary: true,
        text: site && site.source === 'gps' ? 'Refresh GPS' : 'Use GPS', onClick: startGps,
      })
    }
    y += 84
    s.row({
      y, icon: 'ic_pin', label: 'Coordinates', sub: 'Enter by hand', h: 84,
      onClick: () => {
        stopGps()
        const base = site || { lat: 0, lon: 0 }
        edit = {
          lat: Math.round(base.lat * 100) / 100,
          lon: Math.round(base.lon * 100) / 100,
          offset: site && site.zone.kind === 'fixed' ? site.zone.offsetMin : deviceOffsetMin(),
          coarse: true,
        }
        message = ''
        redraw()
        toTop()
      },
    })
    y += 108
  }
  const places = () => {
    s.label({ y, h: 40, text: 'Places', size: 28, color: s.t.accent })
    y += 48
    for (const p of PRESETS) {
      const on = !!site && site.id === p.id
      s.row({
        y, label: p.name, sub: zoneLabel(p.zone, now), h: 80, value: on ? 'In use' : undefined, valueW: on ? 90 : 0,
        onClick: () => {
          choose(p)
          goBack()
        },
      })
      y += 90
    }
  }
  // "Choose a place" on first run goes straight to the list.
  const parts = params.list && !site && !fix && !message ? [places, sources] : [sources, places]
  for (const part of parts) part()
  s.footer(y, goHome)
}

function drawEditor(s) {
  let y = s.header('Coordinates', getState().demo, () => {
    edit = null
    redraw()
  })
  const stepText = () => (edit.coarse ? 'Large steps' : 'Small steps')
  s.button({
    x: 120, y, w: 240, h: 64, size: 27, text: stepText(),
    onClick: () => {
      edit.coarse = !edit.coarse
      redraw()
    },
  })
  y += 78
  const field = (name, title) => {
    const step = edit.coarse ? FIELDS[name].coarse : FIELDS[name].fine
    s.label({ y, h: 32, text: title, size: 24, color: s.t.muted })
    const by = y + 34
    const value = s.label({ x: ROW_X + 90, y: by, w: ROW_W - 180, h: 76, text: fieldText(name, edit[name]), size: 36 })
    const add = (d) => () => {
      edit[name] = stepField(name, edit[name], d)
      setText(value, fieldText(name, edit[name]))
    }
    s.button({ x: ROW_X, y: by, w: 84, h: 76, size: 44, text: '−', onClick: add(-step) })
    s.button({ x: ROW_X + ROW_W - 84, y: by, w: 84, h: 76, size: 44, text: '+', onClick: add(step) })
    y = by + 88
  }
  field('lat', 'Latitude')
  field('lon', 'Longitude')
  field('offset', 'Time zone')
  s.button({
    x: 100, y: y + 6, w: 280, h: 72, primary: true, text: 'Save',
    onClick: () => {
      const { lat, lon, offset } = edit
      edit = null
      choose({
        id: 'manual', name: 'My coordinates', lat, lon, source: 'manual',
        zone: { kind: 'fixed', offsetMin: offset }, fixUtc: null,
      })
      goBack()
    },
  })
  s.button({
    x: 130, y: y + 90, w: 220, h: 66, text: 'Cancel',
    onClick: () => {
      edit = null
      redraw()
    },
  })
  s.rect({ x: 0, y: y + (ROUND ? 236 : 180), w: 2, h: 2, color: s.t.bg })
}

Page({
  onInit(p) {
    params = readParams(p)
  },
  build() {
    edit = null
    message = ''
    redraw()
    if (params.gps) startGps()
  },
  onPause() {
    if (!fix) return
    stopGps()
    message = 'GPS search stopped'
  },
  onResume() {
    if (scene && message === 'GPS search stopped') redraw()
  },
  onDestroy() {
    stopGps()
    scene = null
  },
})
