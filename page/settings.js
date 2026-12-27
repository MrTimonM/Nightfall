import { context, saveSettings, setDemo, clearCache } from '../lib/state/app-state.js'
import { createScene, keepScroll, toTop } from '../lib/ui/tonight-scene.js'
import { setText } from '../lib/ui/kit.js'
import { goBack, goHome } from '../lib/ui/tonight-nav.js'

const NORTH = ['auto', 'magnetic', 'true']
const NORTH_TEXT = { auto: 'Auto', magnetic: 'Magnetic', true: 'True' }

let scene = null
let asking = false // weather consent text is open

function redraw() {
  if (scene) scene.clear()
  const ctx = context()
  scene = createScene(ctx.settings.red)
  if (asking) drawConsent(scene)
  else drawList(scene, ctx)
}

function drawList(s, ctx) {
  const set = ctx.settings
  let y = s.header('Settings', ctx.demo, goBack)
  const row = (o) => {
    const w = s.row({ ...o, y, h: o.sub ? 84 : 76 })
    y += (o.sub ? 84 : 76) + 10
    return w
  }
  const onOff = (v) => (v ? 'On' : 'Off')
  // Simple switches change their own text. Red mode repaints everything.
  const toggle = (label, key, sub) => {
    let on = !!set[key]
    const w = row({
      label, sub, value: onOff(on), valueW: 70,
      onClick: () => {
        on = !on
        saveSettings({ [key]: on })
        setText(w, onOff(on))
      },
    })
  }
  row({
    label: 'Red mode', sub: 'Protects night vision', value: onOff(set.red), valueW: 70,
    onClick: () => {
      saveSettings({ red: !set.red })
      keepScroll(redraw)
    },
  })
  toggle('Vibration', 'haptics', 'One pulse on the core')
  toggle('12-hour time', 'h12')

  let north = Math.max(0, NORTH.indexOf(set.compassRef))
  const northRow = row({
    label: 'Compass', sub: 'North reference', value: NORTH_TEXT[NORTH[north]], valueW: 130,
    onClick: () => {
      north = (north + 1) % NORTH.length
      saveSettings({ compassRef: NORTH[north] })
      setText(northRow, NORTH_TEXT[NORTH[north]])
    },
  })
  y = s.paragraph({
    y, size: 23, w: 360, color: s.t.muted,
    text: 'Magnetic adds the local correction, True adds none. Auto assumes magnetic and warns where that is uncertain.',
  }) + 14

  row({
    label: 'Cloud forecast', sub: 'Through your phone', value: onOff(set.weatherConsent === true), valueW: 70,
    onClick: () => {
      if (set.weatherConsent === true) saveSettings({ weatherConsent: false })
      else asking = true
      if (!asking) return keepScroll(redraw)
      redraw()
      toTop()
    },
  })
  s.label({ y, h: 32, text: 'Weather data by Open-Meteo.com', size: 23, color: s.t.muted })
  y += 44
  const clear = row({
    label: 'Clear cache', sub: 'Forecasts and results', value: '', valueW: 110,
    onClick: () => {
      clearCache()
      setText(clear, 'Cleared')
    },
  })
  row({
    label: 'Demo', sub: ctx.demo ? 'Simulated sky is on' : 'Simulated sky in Dhaka', value: onOff(ctx.demo), valueW: 70,
    onClick: () => {
      setDemo(!ctx.demo)
      keepScroll(redraw)
    },
  })
  s.footer(y, goHome)
}

function drawConsent(s) {
  const answer = (yes) => () => {
    asking = false
    saveSettings({ weatherConsent: yes })
    redraw()
    toTop()
  }
  let y = s.header('Cloud forecast', context().demo, () => {
    asking = false
    redraw()
    toTop()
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
    redraw()
  },
  onDestroy() {
    scene = null
  },
})
