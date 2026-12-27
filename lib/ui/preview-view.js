// Sky Preview layout: chart, core marker with label, time, ruler and controls.
import { widget, prop, align } from '@zos/ui'
import { W, H, ROUND, px, theme, img, background, create, image, label, button } from './kit.js'
import { passTouch, textSlot, textWidth, toggle, roundButton, trackDrag } from './finder-parts.js'
import { createChart } from './preview-chart.js'
import { projectAltAz, placeLabel, rectInCircle, rulerTicks } from '../logic/sky-chart.js'

// The chart sits above the time so that a low southern core is never hidden behind the numbers.
export const CHART = ROUND ? { cx: 240, cy: 194, R: 190 } : { cx: 240, cy: 222, R: 214 }
const BOTTOM = CHART.cy + CHART.R
const TIME_Y = BOTTOM + (ROUND ? -7 : 2)
const RULER_Y = BOTTOM + (ROUND ? 53 : 68) // centre line of the ticks
const DATE_Y = ROUND ? 450 : 524
const RULER_TOP = BOTTOM + 2
export const TICK_GAP = 12 // design units per 10 minutes
const RULER_HALF = ROUND ? 118 : 144
const CORE_TEXT = 'Galactic core'
const TAG_H = 34

export function createPreviewView(red, demo, on) {
  const t = theme(red)
  background(t)
  const chart = createChart(t, CHART)

  passTouch(image({ x: 0, y: H - 210, src: img('fade_bottom', red) }))

  const edge = CHART.R - 15
  const letter = (text, x, y) => passTouch(label(t, { x: x - 15, y: y - 14, w: 30, h: 28, text, size: 21, color: text === 'N' ? t.text : t.muted }))
  letter('N', CHART.cx, CHART.cy - edge)
  letter('S', CHART.cx, CHART.cy + edge)
  letter('E', CHART.cx - edge, CHART.cy)
  letter('W', CHART.cx + edge, CHART.cy)

  // Dims the stars behind the two status lines without looking like a box.
  passTouch(create(null, widget.FILL_RECT, {
    x: px(152), y: px(CHART.cy - CHART.R + 30), w: px(176), h: px(50), radius: px(24), color: chart.sky, alpha: 190,
  }))
  const mode = textSlot({ x: 140, y: CHART.cy - CHART.R + 30, w: 200, h: 28, size: 21, color: t.accent })
  const legend = textSlot({ x: 140, y: CHART.cy - CHART.R + 56, w: 200, h: 24, size: 18, color: t.muted, min: 16 })

  // Shown only while the core is down.
  const capY = BOTTOM - 98
  const capBox = { x: 130, y: capY, w: 220, h: 62 }
  const capBack = passTouch(create(null, widget.FILL_RECT, { x: px(capBox.x), y: px(capBox.y), w: px(capBox.w), h: px(capBox.h), radius: px(26), color: t.panel }))
  const cap1 = textSlot({ x: capBox.x + 8, y: capY + 5, w: capBox.w - 16, h: 28, size: 22, color: t.text })
  const cap2 = textSlot({ x: capBox.x + 8, y: capY + 31, w: capBox.w - 16, h: 26, size: 20, color: t.core })
  const showCap = toggle([capBack, cap1.widget, cap2.widget])

  const marker = passTouch(image({ x: 204, y: 204, src: img('core_target', red) }))
  const tagW = Math.ceil(textWidth(CORE_TEXT, 21)) + 26
  const tagBox = (x, y) => ({ x: px(x), y: px(y), w: px(tagW), h: px(TAG_H), radius: px(TAG_H / 2) })
  const tagBack = passTouch(create(null, widget.FILL_RECT, { ...tagBox(0, 0), color: t.bg }))
  const tagLine = passTouch(create(null, widget.STROKE_RECT, { ...tagBox(0, 0), color: t.accent, line_width: px(2) }))
  const tagText = passTouch(label(t, { x: 0, y: 0, w: tagW, h: TAG_H, text: CORE_TEXT, size: 21 }))
  const showMarker = toggle([marker])
  const showTag = toggle([tagBack, tagLine, tagText])
  showMarker(false)
  showTag(false)

  const ruler = create(null, widget.CANVAS, { x: 0, y: px(RULER_TOP), w: px(W), h: px(H - RULER_TOP) })
  const time = textSlot({ x: 146, y: TIME_Y, w: 188, h: 46, size: 46, color: t.text })
  const date = textSlot({ x: ROUND ? 172 : 120, y: DATE_Y, w: ROUND ? 136 : 240, h: 24, size: 19, color: t.muted, min: 16 })

  const drag = trackDrag(ruler, { start: on.dragStart, move: on.drag, end: on.dragEnd })

  const side = ROUND
    ? { back: [60, 316], now: [420, 316], minus: [110, 390], plus: [370, 390] }
    : { back: [44, 424], now: [436, 424], minus: [56, 498], plus: [424, 498] }
  roundButton(t, { cx: side.back[0], cy: side.back[1], r: 28, icon: 'ic_back', onClick: on.back })
  roundButton(t, { cx: side.minus[0], cy: side.minus[1], text: '–', size: 38, onClick: () => on.step(-1) })
  roundButton(t, { cx: side.plus[0], cy: side.plus[1], text: '+', size: 40, onClick: () => on.step(1) })
  const showNow = toggle(roundButton(t, { cx: side.now[0], cy: side.now[1], r: 28, text: 'Now', size: 22, onClick: on.now }))

  // Places a label must not cover: letters, mode text, buttons.
  const round = (c, r) => ({ x: c[0] - r, y: c[1] - r, w: 2 * r, h: 2 * r })
  const busy = [
    { x: 150, y: CHART.cy - CHART.R, w: 180, h: 80 },
    round([CHART.cx, CHART.cy + edge], 13),
    round([CHART.cx - edge, CHART.cy], 14),
    round([CHART.cx + edge, CHART.cy], 14),
    round(side.back, 30),
    round(side.now, 30),
    round(side.minus, 32),
    round(side.plus, 32),
  ]
  const screen = { cx: 240, cy: 240, r: 234 }
  const fits = (r) => r.y >= 6 && r.y + r.h <= BOTTOM + 2 && (ROUND ? rectInCircle(r, screen) : r.x >= 6 && r.x + r.w <= W - 6)

  let rulerKey = ''

  return {
    chart,
    drag,
    /** core: {altDeg, azDeg}. Moves the marker and its label, or hides both. */
    core(core) {
      const p = projectAltAz(core.altDeg, core.azDeg, CHART)
      showMarker(!!p)
      if (!p) return showTag(false)
      marker.setProperty(prop.MORE, { x: px(p.x - 36), y: px(p.y - 36) })
      const q = placeLabel(p.x, p.y, 26, tagW, TAG_H, busy, fits)
      showTag(!!q)
      if (!q) return
      tagBack.setProperty(prop.MORE, { ...tagBox(q.x, q.y), color: t.bg })
      tagLine.setProperty(prop.MORE, { ...tagBox(q.x, q.y), color: t.accent, line_width: px(2) })
      tagText.setProperty(prop.MORE, { x: px(q.x), y: px(q.y), w: px(tagW), h: px(TAG_H) })
    },
    /** Two lines while the core is down, or null. */
    hidden(lines) {
      showCap(!!lines)
      if (!lines) return
      cap1.set(lines[0])
      cap2.set(lines[1])
    },
    /** o: { time, date, otherDay, live, sky } */
    text(o) {
      time.set(o.time)
      date.set(o.date, o.otherDay ? t.accent : t.muted)
      mode.set((demo ? 'DEMO · ' : '') + (o.live ? 'NOW' : 'PREVIEW'), o.live && !demo ? t.live : demo ? t.core : t.accent)
      legend.set(o.sky || 'As seen looking up', o.sky ? t.core : t.muted)
      showNow(!o.live)
    },
    /** Ticks for a possibly fractional position while a finger is moving the ruler. */
    ruler(utc, offsetMin) {
      const key = Math.round(utc / 10000) + '|' + offsetMin
      if (key === rulerKey) return
      rulerKey = key
      const y = RULER_Y - RULER_TOP
      ruler.clear({ x: px(240 - RULER_HALF - 6), y: px(y - 20), w: px(RULER_HALF * 2 + 12), h: px(40) })
      const ticks = rulerTicks(utc, offsetMin, TICK_GAP, RULER_HALF)
      ruler.setPaint({ color: t.accent, line_width: Math.max(1, px(2)) })
      for (let i = 0; i < ticks.length; i += 2) {
        const dx = ticks[i]
        const h = ticks[i + 1] === 2 ? 10 : 6
        const x = px(240 + dx)
        ruler.drawLine({ x1: x, y1: px(y - h), x2: x, y2: px(y + h), color: Math.abs(dx) > RULER_HALF * 0.78 || !ticks[i + 1] ? t.dim : t.muted })
      }
      ruler.setPaint({ color: t.accent, line_width: px(5) })
      ruler.drawLine({ x1: px(240), y1: px(y - 14), x2: px(240), y2: px(y + 14), color: t.accent })
    },
  }
}

/** Shown instead of the chart when no site is known. */
export function createNoSite(red, on) {
  const t = theme(red)
  background(t)
  label(t, { x: 60, y: 150, w: 360, h: 50, text: 'Set a location', size: 38 })
  label(t, { x: 60, y: 202, w: 360, h: 40, text: 'Needed to draw your sky', size: 25, color: t.muted, align: align.CENTER_H })
  button(t, { x: 120, y: 270, w: 240, h: 66, primary: true, text: 'Location', onClick: on.location })
  button(t, { x: 150, y: 352, w: 180, h: 60, text: 'Back', size: 27, onClick: on.back })
}
