import { context, saveSettings, setDemo, clearCache } from '../lib/state/app-state.js'
import { createList } from '../lib/ui/list.js'
import { createScene, toTop } from '../lib/ui/tonight-scene.js'
import { goBack, goHome } from '../lib/ui/tonight-nav.js'

const NORTH = ['auto', 'magnetic', 'true']
const NORTH_TEXT = { auto: 'Auto', magnetic: 'Magnetic', true: 'True' }

let list = null
let scene = null // weather consent text, a page of its own
let asking = false

const onOff = (v) => (v ? 'On' : 'Off')

function redraw(keep) {
  const ctx = context()
  if (scene) {
    scene.clear()
    scene = null
    toTop()
  }
  if (!asking) return drawList(ctx, keep)
  list.clear()
  scene = createScene(ctx.settings.red)
  drawConsent(scene)
}

function drawList(ctx, keep) {
  const set = ctx.settings
  const rows = []
  // A simple switch changes its own text. Red mode, weather and demo repaint the list in place.
  const toggle = (label, sub, key) => {
    let on = !!set[key]
    const at = rows.length
    rows.push({
      label, sub, value: onOff(on),
      onClick: () => {
        on = !on
        saveSettings({ [key]: on })
        list.update(at, { value: onOff(on) })
      },
    })
  }
  rows.push({
    label: 'Red mode', sub: 'Protects night vision', value: onOff(set.red),
    onClick: () => {
      saveSettings({ red: !set.red })
      redraw(true)
    },
  })
  toggle('Vibration', 'One pulse on the core', 'haptics')
  toggle('12-hour time', undefined, 'h12')

  let north = Math.max(0, NORTH.indexOf(set.compassRef))
  const compassAt = rows.length
  rows.push({
    label: 'Compass', sub: 'North reference', value: NORTH_TEXT[NORTH[north]], valueW: 130,
    onClick: () => {
      north = (north + 1) % NORTH.length
      saveSettings({ compassRef: NORTH[north] })
      list.update(compassAt, { value: NORTH_TEXT[NORTH[north]] })
    },
  })
  rows.push({ note: 'Magnetic adds the local correction, True adds none. Auto assumes magnetic and warns where that is uncertain.', size: 23 })
  rows.push({
    label: 'Cloud forecast', sub: 'Through your phone', value: onOff(set.weatherConsent === true),
    onClick: () => {
      if (set.weatherConsent === true) saveSettings({ weatherConsent: false })
      else asking = true
      redraw(true)
    },
  })
  rows.push({ note: 'Weather data by Open-Meteo.com', size: 23 })
  const clearAt = rows.length
  rows.push({
    label: 'Clear cache', sub: 'Forecasts and results', value: '', valueW: 110,
    onClick: () => {
      clearCache()
      list.update(clearAt, { value: 'Cleared' })
    },
  })
  rows.push({
    label: 'Demo', sub: ctx.demo ? 'Simulated sky is on' : 'Simulated sky in Dhaka', value: onOff(ctx.demo),
    onClick: () => {
      setDemo(!ctx.demo)
      redraw(true)
    },
  })
  rows.push({ button: 'Tonight', onClick: goHome })
  list.show({ title: 'Settings', demo: ctx.demo, red: set.red, rows, onBack: goBack }, keep)
}

function drawConsent(s) {
  const answer = (yes) => () => {
    asking = false
    saveSettings({ weatherConsent: yes })
    redraw()
  }
  let y = s.header('Cloud forecast', context().demo, () => {
    asking = false
    redraw()
  })
  y = s.paragraph({
    y, size: 27, w: 380,
    text: 'To fetch hourly cloud cover, Nightfall sends your approximate location, rounded to about 11 km, to Open-Meteo.com through your phone.',
  })
  y = s.paragraph({
    y: y + 10, size: 25, w: 380, color: s.t.muted,
    text: 'Nothing else is sent. Everything except clouds works without it.',
  })
  s.button({ x: 90, y: y + 18, w: 300, h: 72, primary: true, text: 'Allow', onClick: answer(true) })
  s.button({ x: 90, y: y + 102, w: 300, h: 72, text: 'Not now', onClick: answer(false) })
  s.rect({ x: 0, y: y + 258, w: 2, h: 2, color: s.t.bg })
}

Page({
  build() {
    asking = false
    list = createList()
    redraw()
  },
  onDestroy() {
    scene = list = null
  },
})
