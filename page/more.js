import { context, saveSettings, setDemo } from '../lib/state/app-state.js'
import { createScene, keepScroll } from '../lib/ui/tonight-scene.js'
import { go, goBack, passHome } from '../lib/ui/tonight-nav.js'

let scene = null

function draw() {
  const ctx = context()
  const { red } = ctx.settings
  if (scene) scene.clear()
  const s = (scene = createScene(red))
  let y = s.header('More', ctx.demo, goBack)
  const add = (o) => {
    s.row({ ...o, y })
    y += (o.h || 76) + 10
  }
  const repaint = () => keepScroll(draw)
  add({ icon: 'ic_list', label: 'Outlook', sub: 'Next seven nights', h: 84, onClick: () => go('page/outlook') })
  add({ icon: 'ic_moon', label: 'Moon', onClick: () => go('page/moon') })
  add({
    icon: 'ic_red', label: 'Red mode', value: red ? 'On' : 'Off', valueW: 60,
    onClick: () => {
      saveSettings({ red: !red })
      repaint()
    },
  })
  add({
    icon: 'ic_pin', label: 'Location', sub: ctx.site ? ctx.site.name : 'Not set', h: 84,
    onClick: () => go('page/location'),
  })
  if (ctx.site) add({ icon: 'ic_info', label: 'Why this time', onClick: () => go('page/why') })
  if (ctx.site) add({ chip: 'nav_small', label: 'Live finder', onClick: () => go('page/finder') })
  add({ icon: 'ic_gear', label: 'Settings', onClick: () => go('page/settings') })
  add({
    icon: 'ic_demo', label: 'Demo', sub: ctx.demo ? 'Tap to go live' : 'Simulated Dhaka', h: 84,
    value: ctx.demo ? 'On' : 'Off', valueW: 60,
    onClick: () => {
      setDemo(!ctx.demo)
      repaint()
    },
  })
  s.footer(y, goBack)
}

Page({
  build() {
    if (!passHome()) draw()
  },
  onResume() {
    if (scene && !passHome()) keepScroll(draw)
  },
  onDestroy() {
    scene = null
  },
})
