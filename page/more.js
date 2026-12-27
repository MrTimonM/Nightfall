import { context, saveSettings, setDemo } from '../lib/state/app-state.js'
import { createList } from '../lib/ui/list.js'
import { go, goBack, passHome } from '../lib/ui/tonight-nav.js'

let list = null

function draw(keep) {
  const ctx = context()
  const { red } = ctx.settings
  const rows = [
    { icon: 'ic_list', label: 'Outlook', sub: 'Next seven nights', onClick: () => go('page/outlook') },
    { icon: 'ic_moon', label: 'Moon', onClick: () => go('page/moon') },
    {
      icon: 'ic_red', label: 'Red mode', value: red ? 'On' : 'Off',
      onClick: () => {
        saveSettings({ red: !red })
        draw(true)
      },
    },
    { icon: 'ic_pin', label: 'Location', sub: ctx.site ? ctx.site.name : 'Not set', onClick: () => go('page/location') },
  ]
  if (ctx.site) {
    rows.push({ icon: 'ic_info', label: 'Why this time', onClick: () => go('page/why') })
    rows.push({ icon: 'ic_finder', label: 'Live finder', onClick: () => go('page/finder') })
  }
  rows.push({ icon: 'ic_gear', label: 'Settings', onClick: () => go('page/settings') })
  rows.push({
    icon: 'ic_demo', label: 'Demo', sub: ctx.demo ? 'Tap to go live' : 'Simulated Dhaka', value: ctx.demo ? 'On' : 'Off',
    onClick: () => {
      setDemo(!ctx.demo)
      draw(true)
    },
  })
  rows.push({ button: 'Tonight', onClick: goBack })
  list.show({ title: 'More', demo: ctx.demo, red, rows, onBack: goBack }, keep)
}

Page({
  build() {
    if (passHome()) return
    list = createList()
    draw()
  },
  onResume() {
    if (list && !passHome()) draw(true)
  },
  onDestroy() {
    list = null
  },
})
