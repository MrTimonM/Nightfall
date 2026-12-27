import { widget } from '@zos/ui'
import { context } from '../lib/state/app-state.js'
import { moonDisc, moonEvents, moonOverlap, nightDate } from '../lib/logic/tonight-model.js'
import { createScene, W } from '../lib/ui/tonight-scene.js'
import { create, px } from '../lib/ui/kit.js'
import { go, goBack, goHome } from '../lib/ui/tonight-nav.js'
import { cloudsFor, tonightResult } from '../lib/ui/tonight-data.js'

const R = 74

/** Lit half plus or minus half an ellipse, so the lit area equals the fraction. */
function drawDisc(s, y, illum, litRight) {
  const size = 2 * R + 12
  const c = s.keep(create(null, widget.CANVAS, { x: px((W - size) / 2), y: px(y), w: px(size), h: px(size) }))
  const mid = px(size) / 2
  const r = px(R)
  const lit = s.t.red ? s.t.text : 0xe9e4ff
  const dark = s.t.red ? 0x2a0000 : 0x1c1933
  const d = moonDisc(illum)
  c.drawCircle({ center_x: mid, center_y: mid, radius: r, color: dark })
  const pts = []
  const side = litRight ? 1 : -1
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI - Math.PI / 2
    pts.push({ x: Math.round(mid + side * r * Math.cos(a)), y: Math.round(mid + r * Math.sin(a)) })
  }
  c.drawPoly({ data_array: pts, color: lit })
  const rx = Math.round(d.rx * r)
  if (rx > 0) {
    c.drawEllipse({ center_x: mid, center_y: mid, radius_x: rx, radius_y: r, color: d.gibbous ? lit : dark })
  }
  c.strokeCircle({ center_x: mid, center_y: mid, radius: r + px(3), color: s.t.dim, line_width: 2 })
}

Page({
  build() {
    const ctx = context()
    const s = createScene(ctx.settings.red)
    let y = s.header('Moon', ctx.demo, goBack)
    if (!ctx.site) {
      y = s.paragraph({ y: y + 40, text: 'Set a location to see the Moon tonight.' })
      s.button({ x: 100, y: y + 24, w: 280, h: 70, primary: true, text: 'Location', onClick: () => go('page/location') })
      s.footer(y + 110, goHome)
      return
    }
    const r = tonightResult(ctx, cloudsFor(ctx)).result
    const m = r.moon
    // Waxing is lit on the right seen from the north, on the left from the south.
    drawDisc(s, y - 6, m.illum, (m.phaseDeg < 180) === (ctx.site.lat >= 0))
    y += 2 * R + 14
    s.label({ y, h: 64, text: Math.round(m.illum * 100) + '% lit', size: 50 })
    s.label({ y: y + 62, h: 38, text: m.phaseName, size: 28, color: s.t.muted })
    y += 114
    s.label({ y, h: 34, text: nightDate(r.night, ctx.zone), size: 25, color: s.t.accent })
    y += 40
    for (const line of moonEvents(m, ctx.zone, ctx.settings.h12)) {
      s.label({ y, h: 42, text: line, size: 31 })
      y += 44
    }
    y = s.paragraph({ y: y + 12, text: moonOverlap(r), size: 26, w: 370, color: s.t.muted })
    y = s.paragraph({ y: y + 10, text: 'The drawing shows the lit share, not the tilt in your sky.', size: 23, w: 350, color: s.t.muted })
    s.footer(y, goHome)
  },
})
