// Paints the sky chart on one canvas in two passes.
//  base:   disc, soft band, figure lines, bright stars. Cheap enough to run while scrubbing.
//  detail: dust grains and faint stars, added on top in short slices once the chart is at rest.
import { widget } from '@zos/ui'
import { W, px, create, img } from './kit.js'
import { prepareSky, baseFrame, detailFrame, starRadius } from '../logic/sky-chart.js'
import * as SKY from '../data/sky.js'

const SLICE = 130 // detail draws per turn, so touches are handled in between
const BAND_STEP = 3 // every 3rd plane sample: 9 degrees of longitude

const PALETTE = {
  sky: 0x070818,
  ring: 0x3d3659,
  line: 0x6f62a6,
  star: [0xffffff, 0xe6e0ff, 0xb3a8dc, 0x8a80b5],
  dust: [0x54487c, 0x8470ae, 0xbf9fcc, 0xf5d5c4],
}
const PALETTE_RED = {
  sky: 0x0a0000,
  ring: 0x500000,
  line: 0x780000,
  star: [0xff0000, 0xd80000, 0xa00000, 0x700000],
  dust: [0x380000, 0x600000, 0x900000, 0xc00000],
}

export function createChart(t, g) {
  const c = t.red ? PALETTE_RED : PALETTE
  const sky = prepareSky(SKY)
  const height = g.cy + g.R + 6
  const canvas = create(null, widget.CANVAS, { x: 0, y: 0, w: px(W), h: px(height) })
  const glow = {
    a: [img('glow_a', t.red), 48],
    b: [img('glow_b', t.red), 32],
    c: [img('glow_c', t.red), 20],
  }
  let timer = null

  function stopDetail() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function sprite(kind, x, y, alpha) {
    const s = glow[kind]
    canvas.drawImage({ x: px(x - s[1]), y: px(y - s[1]), w: px(s[1] * 2), h: px(s[1] * 2), alpha: Math.round(alpha), image: s[0] })
  }

  function drawStars(list, from, to) {
    for (let i = from; i < to; i += 3) {
      const m = list[i + 2]
      const color = c.star[m < 1.6 ? 0 : m < 2.4 ? 1 : m < 3 ? 2 : 3]
      canvas.drawCircle({ center_x: px(list[i]), center_y: px(list[i + 1]), radius: Math.max(1, Math.round(px(starRadius(m) * 10) / 10)), color })
    }
  }

  function base(M) {
    stopDetail()
    const f = baseFrame(sky, M, g, BAND_STEP)
    canvas.clear({ x: 0, y: 0, w: px(W), h: px(height) })
    canvas.drawCircle({ center_x: px(g.cx), center_y: px(g.cy), radius: px(g.R), color: c.sky })
    const B = f.band
    for (let i = 0; i < B.length; i += 5) {
      sprite('a', B[i], B[i + 1], (60 + 190 * B[i + 2]) * B[i + 4])
    }
    for (let i = 0; i < B.length; i += 5) {
      if (B[i + 2] > 0.3) sprite('b', B[i], B[i + 1], 190 * B[i + 2] * B[i + 4])
      if (B[i + 2] > 0.75) sprite('c', B[i], B[i + 1], 170 * B[i + 2] * B[i + 4])
    }
    // Cover any glow that reaches past the horizon, then draw the horizon itself.
    canvas.setPaint({ color: t.bg, line_width: px(50) })
    canvas.strokeCircle({ center_x: px(g.cx), center_y: px(g.cy), radius: px(g.R + 25), color: t.bg })
    canvas.setPaint({ color: c.ring, line_width: Math.max(1, px(2)) })
    canvas.strokeCircle({ center_x: px(g.cx), center_y: px(g.cy), radius: px(g.R), color: c.ring })
    canvas.setPaint({ color: c.line, line_width: 1 })
    const L = f.lines
    for (let i = 0; i < L.length; i += 4) {
      canvas.drawLine({ x1: px(L[i]), y1: px(L[i + 1]), x2: px(L[i + 2]), y2: px(L[i + 3]), color: c.line })
    }
    drawStars(f.stars, 0, f.stars.length)
  }

  function detail(M) {
    stopDetail()
    const d = detailFrame(sky, M, g)
    let i = 0
    let j = 0
    const slice = () => {
      timer = null
      let n = SLICE
      for (; n > 0 && i < d.dust.length; n--, i += 3) {
        const s = d.dust[i + 2]
        const x = px(d.dust[i])
        const y = px(d.dust[i + 1])
        if (s > 1) canvas.drawCircle({ center_x: x, center_y: y, radius: 1, color: c.dust[s] })
        else canvas.drawPixel({ x, y, color: c.dust[s] })
      }
      const to = Math.min(d.stars.length, j + n * 3)
      drawStars(d.stars, j, to)
      j = to
      if (i < d.dust.length || j < d.stars.length) timer = setTimeout(slice, 12)
    }
    slice()
  }

  return { canvas, sky: c.sky, base, detail, stop: stopDetail }
}
