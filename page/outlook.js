import { addNights } from '../lib/astro/night.js'
import { context } from '../lib/state/app-state.js'
import { outlookRow, coverageText, nightDate } from '../lib/logic/tonight-model.js'
import { createList } from '../lib/ui/list.js'
import { go, goBack, goHome, passHome } from '../lib/ui/tonight-nav.js'
import { cloudsFor, currentNight, nightResult, wantsWeather } from '../lib/ui/tonight-data.js'

const NIGHTS = 7

let list = null
let timer = null

function draw() {
  const ctx = context()
  const { red, h12 } = ctx.settings
  const show = (rows) => list.show({ title: 'Outlook', demo: ctx.demo, red, rows, onBack: goBack })
  if (!ctx.site) {
    show([
      { note: 'Set a location to see the next seven nights.', size: 27 },
      { button: 'Location', primary: true, onClick: () => go('page/location') },
      { button: 'Tonight', onClick: goHome },
    ])
    return
  }
  const entry = cloudsFor(ctx)
  const first = currentNight(ctx)
  const nights = []
  for (let i = 0; i < NIGHTS; i++) nights.push({ night: i ? addNights(first, i, ctx.zone) : first, target: null })
  const rows = nights.map((n) => ({
    night: nightDate(n.night, ctx.zone), main: '…', detail: '',
    onClick: () => {
      if (n.target) go(n.target.page, { utc: n.target.utc })
    },
  }))
  rows.push({ note: coverageText({ demo: ctx.demo, consent: wantsWeather(ctx), hours: entry && entry.hours, zone: ctx.zone, h12 }) })
  rows.push({ button: 'Tonight', onClick: goHome })
  show(rows)

  // One night per tick keeps the list responsive while it fills.
  let i = 0
  const fill = () => {
    const n = nights[i]
    n.target = outlookRow(nightResult(ctx, n.night, entry), ctx.zone, h12)
    list.update(i, { main: n.target.main, detail: n.target.detail })
    timer = ++i < nights.length ? setTimeout(fill, 30) : null
  }
  timer = setTimeout(fill, 30)
}

Page({
  build() {
    if (passHome()) return
    list = createList()
    draw()
  },
  onResume() {
    if (list) passHome()
  },
  onDestroy() {
    if (timer) clearTimeout(timer)
    timer = null
    list = null
  },
})
