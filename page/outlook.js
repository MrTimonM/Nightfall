import { addNights } from '../lib/astro/night.js'
import { context } from '../lib/state/app-state.js'
import { outlookRow, coverageText, nightDate } from '../lib/logic/tonight-model.js'
import { createScene, align, ROW_X, ROW_W } from '../lib/ui/tonight-scene.js'
import { setText } from '../lib/ui/kit.js'
import { go, goBack, goHome, passHome } from '../lib/ui/tonight-nav.js'
import { cloudsFor, currentNight, nightResult, wantsWeather } from '../lib/ui/tonight-data.js'

const NIGHTS = 7
const ROW_H = 122

let scene = null
let timer = null

function rowAt(s, y, date, onClick) {
  s.button({ x: ROW_X, y, w: ROW_W, h: ROW_H, radius: 34, text: '', onClick })
  const line = (dy, h, text, size, color) => {
    const w = s.label({ x: ROW_X + 28, y: y + dy, w: ROW_W - 56, h, text, size, color, align: align.LEFT })
    if (w.setEnable) w.setEnable(false)
    return w
  }
  return {
    date: line(10, 32, date, 23, s.t.accent),
    main: line(40, 44, '…', 35, s.t.text),
    detail: line(83, 32, '', 23, s.t.muted),
  }
}

function draw() {
  const ctx = context()
  const s = (scene = createScene(ctx.settings.red))
  let y = s.header('Outlook', ctx.demo, goBack)
  if (!ctx.site) {
    y = s.paragraph({ y: y + 40, text: 'Set a location to see the next seven nights.' })
    s.button({ x: 100, y: y + 24, w: 280, h: 70, primary: true, text: 'Location', onClick: () => go('page/location') })
    s.footer(y + 110, goHome)
    return
  }
  const entry = cloudsFor(ctx)
  const first = currentNight(ctx)
  const rows = []
  for (let i = 0; i < NIGHTS; i++) {
    const night = i ? addNights(first, i, ctx.zone) : first
    const r = { night, target: null }
    r.w = rowAt(s, y, nightDate(night, ctx.zone), () => {
      if (r.target) go(r.target.page, { utc: r.target.utc })
    })
    rows.push(r)
    y += ROW_H + 10
  }
  y = s.paragraph({
    y: y + 10,
    text: coverageText({
      demo: ctx.demo, consent: wantsWeather(ctx), hours: entry && entry.hours, zone: ctx.zone, h12: ctx.settings.h12,
    }),
    size: 24, w: 340, color: s.t.muted,
  })
  s.footer(y, goHome)

  // One night per tick keeps scrolling smooth.
  let i = 0
  const fill = () => {
    const r = rows[i++]
    r.target = outlookRow(nightResult(ctx, r.night, entry), ctx.zone, ctx.settings.h12)
    setText(r.w.main, r.target.main)
    setText(r.w.detail, r.target.detail)
    timer = i < rows.length ? setTimeout(fill, 30) : null
  }
  timer = setTimeout(fill, 30)
}

Page({
  build() {
    if (!passHome()) draw()
  },
  onResume() {
    if (scene) passHome()
  },
  onDestroy() {
    if (timer) clearTimeout(timer)
    timer = null
    scene = null
  },
})
