import { context } from '../lib/state/app-state.js'
import { reasonText, rangeText, nightDate } from '../lib/logic/tonight-model.js'
import { createScene } from '../lib/ui/tonight-scene.js'
import { go, goBack, goHome, readParams } from '../lib/ui/tonight-nav.js'
import { cloudsFor, currentNight, nightResult, tonightResult } from '../lib/ui/tonight-data.js'

let utc = null

Page({
  onInit(p) {
    const v = readParams(p).utc
    utc = typeof v === 'number' ? v : null
  },
  build() {
    const ctx = context()
    const s = createScene(ctx.settings.red)
    if (!ctx.site) {
      let y = s.header('Why this time', ctx.demo, goBack)
      y = s.paragraph({ y: y + 40, text: 'Set a location first.' })
      s.button({ x: 100, y: y + 24, w: 280, h: 70, primary: true, text: 'Location', onClick: () => go('page/location') })
      s.footer(y + 110, goHome)
      return
    }
    const entry = cloudsFor(ctx)
    const r = utc ? nightResult(ctx, currentNight(ctx, utc), entry) : tonightResult(ctx, entry).result
    let y = s.header(r.window ? 'Why this time' : 'Why no window', ctx.demo, goBack)
    s.label({ y, h: 34, text: nightDate(r.night, ctx.zone), size: 25, color: s.t.accent })
    y += 40
    s.fitted({
      y, h: 62, size: r.window ? 50 : 42,
      text: r.window ? rangeText(r.window, ctx.zone, ctx.settings.h12) : reasonText(r.reason).headline,
    })
    y += 78
    // The closing caution is shown once, below.
    for (const line of r.why.filter((x) => !/can still hide it/.test(x))) y = s.paragraph({ y, text: line, size: 27, w: 384 }) + 14
    const rule = 'Nightfall waits until the Sun is 18° below the horizon and the core is at least 10° above it.'
    y = s.paragraph({ y: y + 6, text: rule, size: 25, w: 384, color: s.t.muted }) + 14
    y = s.paragraph({ y, text: 'Terrain, haze and local lights can still hide it.', size: 25, w: 384, color: s.t.muted })
    if (r.weatherUsed) y = s.paragraph({ y: y + 10, text: 'Weather data by Open-Meteo.com', size: 23, color: s.t.muted })
    s.footer(y, goHome)
  },
})
