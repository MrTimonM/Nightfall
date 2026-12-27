// Draws a Live Finder view. All widgets are created once and then updated in place.
import { widget, prop } from '@zos/ui'
import { W, H, ROUND, px, theme, img, background, create, image, label, button, halfWidthAt } from './kit.js'
import { passTouch, textSlot, textWidth, toggle, roundButton, trackDrag } from './finder-parts.js'
import { arcDots, ARC_LIMIT_DEG } from '../logic/finder-model.js'

const D2R = Math.PI / 180
const OY = ROUND ? 0 : 34 // a rectangular screen has room to spare, so everything sits lower
const AX = 240
const AY = 230 + OY // centre of the arrow and of the arc
const ARC_R = 102
const TARGET_HALF = 36
const DIAL_Y = AY - 22
// Canvas area that changes: the arc and the pictograms.
const BOX = { x: 96, y: AY - 134, w: 288, h: 214 }
const BIG = { x: 48, y: 292 + OY, w: 384, h: 74 }
const SUB_Y = 366 + OY
const NOTE_Y = ROUND ? 411 : 474
const MAIN_BTN_Y = ROUND ? 402 : 452

export function createFinderView(red, demo, on) {
  const t = theme(red)
  const tones = { live: t.live, warn: t.core, muted: t.muted, accent: t.accent }
  background(t)

  const canvas = create(null, widget.CANVAS, { x: 0, y: 0, w: px(W), h: px(H) })
  const field = starField(t)
  for (let i = 0; i < field.length; i++) drawStar(canvas, field[i])

  passTouch(image({ x: 0, y: 0, src: img('finder_ticks', red) }))
  passTouch(image({ x: 226, y: 9, src: img('finder_index', red) }))

  const status = textSlot({ x: 130, y: 59 + OY / 2, w: 230, h: 34, size: 25, color: t.muted })
  const dotY = 69 + OY / 2
  const dot = passTouch(create(null, widget.FILL_RECT, { x: px(180), y: px(dotY), w: px(14), h: px(14), radius: px(7), color: t.muted }))

  const rows = [0, 1, 2].map((i) => textSlot({ x: 92, y: AY - 100 + i * 54, w: 296, h: 44, size: 25, color: t.text, min: 20 }))
  // Letters of the north-up dial used by the states without a live heading.
  const dial = ['N', 'E', 'S', 'W'].map((text, i) => passTouch(label(t, {
    x: AX - 15 + Math.round(38 * Math.sin(i * 90 * D2R)), y: DIAL_Y - 14 - Math.round(38 * Math.cos(i * 90 * D2R)),
    w: 30, h: 28, text, size: 20, color: i ? t.muted : t.text,
  })))
  const showDial = toggle(dial)
  const arrow = passTouch(image({ x: AX - 100, y: AY - 100, src: img('arrow', red) }))
  const target = passTouch(image({ x: AX - TARGET_HALF, y: AY - ARC_R - TARGET_HALF, src: img('target', red) }))

  const big = textSlot({ ...BIG, size: 60, color: t.text, min: 28 })
  const sub = textSlot({ x: ROUND ? 142 : 60, y: SUB_Y, w: ROUND ? 196 : 360, h: 44, size: 33, color: t.muted })
  const wideSub = textSlot({ x: 66, y: SUB_Y - 9, w: 348, h: 40, size: 27, color: t.muted })
  // The second line is short because the round screen narrows quickly down there.
  const noteW = ROUND ? [250, 170] : [340, 340]
  const note = noteW.map((w, i) => textSlot({ x: (W - w) / 2, y: NOTE_Y + i * 24, w, h: 26, size: 21, color: t.muted, min: 18 }))

  const drag = trackDrag(canvas, {
    start: () => on.dragStart && on.dragStart(),
    move: (dx) => on.drag && on.drag(dx),
    end: (tap) => tap && on.tap(),
  })

  roundButton(t, { cx: ROUND ? 48 : 46, cy: ROUND ? 270 : 500, r: 28, icon: 'ic_back', onClick: on.back })
  let turnKeys = () => {}
  if (demo) {
    const y = ROUND ? 398 : 420
    const x = ROUND ? 104 : 52
    turnKeys = toggle([
      ...roundButton(t, { cx: x, cy: y, text: '<', onClick: () => on.turn(-1) }),
      ...roundButton(t, { cx: W - x, cy: y, text: '>', onClick: () => on.turn(1) }),
    ])
  }
  const mainBtn = button(t, { x: 124, y: MAIN_BTN_Y, w: 232, h: 58, primary: true, size: 28, text: '', onClick: on.action })
  const showBtn = toggle([mainBtn])
  const showArrow = toggle([arrow])
  const showTarget = toggle([target])
  showBtn(false)

  let last = {}

  function setLabel(text, color) {
    if (last.label === text + color) return
    last.label = text + color
    const w = textWidth(text, 25)
    status.set(text, color)
    dot.setProperty(prop.MORE, { x: px(245 - w / 2 - 25), y: px(dotY), w: px(14), h: px(14), radius: px(7), color })
  }

  function wipe(withStars) {
    canvas.clear({ x: px(BOX.x), y: px(BOX.y), w: px(BOX.w), h: px(BOX.h) })
    if (!withStars) return // pictures and detail text stay clean
    for (let i = 0; i < field.length; i++) if (field[i].inBox) drawStar(canvas, field[i])
  }

  function drawArc(turn) {
    if (last.scene === 'arc' + turn) return
    last.scene = 'arc' + turn
    showDial(false)
    wipe(true)
    const dots = arcDots(turn, 6, 12)
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i] * D2R
      // Dots grow and brighten toward the target, so the arc shows which way to turn.
      const k = (i + 1) / dots.length
      canvas.drawCircle({
        center_x: px(AX + ARC_R * Math.sin(a)),
        center_y: px(AY - ARC_R * Math.cos(a)),
        radius: px(k > 0.6 ? 3 : 2),
        color: k > 0.35 ? t.accent : t.dim,
      })
    }
    const far = Math.abs(turn) > ARC_LIMIT_DEG
    showTarget(!far)
    if (!far) moveTarget(AX + ARC_R * Math.sin(turn * D2R), AY - ARC_R * Math.cos(turn * D2R))
  }

  function moveTarget(x, y) {
    const k = Math.round(x) + ',' + Math.round(y)
    if (last.target === k) return
    last.target = k
    target.setProperty(prop.MORE, { x: px(x - TARGET_HALF), y: px(y - TARGET_HALF) })
  }

  /** Still picture for states without guidance. Never looks like a live needle. */
  function drawPictogram(mode, azDeg) {
    const key = mode + Math.round(azDeg || 0)
    if (last.scene === key) return
    last.scene = key
    wipe()
    canvas.setPaint({ color: t.accent, line_width: px(3) })
    const cy = DIAL_Y
    let star = null
    showDial(mode === 'MANUAL' || mode === 'STALE' || mode === 'WAIT')
    if (mode === 'BELOW') {
      canvas.drawLine({ x1: px(AX - 104), y1: px(cy), x2: px(AX + 104), y2: px(cy), color: t.accent })
      star = [AX, cy + 44]
    } else if (mode === 'BRIGHT') {
      canvas.setPaint({ color: t.core, line_width: px(4) })
      canvas.strokeCircle({ center_x: px(AX), center_y: px(cy), radius: px(30), color: t.core })
      for (let a = 0; a < 360; a += 45) {
        const s = Math.sin(a * D2R)
        const c = Math.cos(a * D2R)
        canvas.drawLine({ x1: px(AX + 44 * s), y1: px(cy - 44 * c), x2: px(AX + 60 * s), y2: px(cy - 60 * c), color: t.core })
      }
    } else if (mode === 'CALIBRATE') {
      canvas.strokeCircle({ center_x: px(AX - 38), center_y: px(cy), radius: px(37), color: t.accent })
      canvas.strokeCircle({ center_x: px(AX + 38), center_y: px(cy), radius: px(37), color: t.accent })
    } else if (mode === 'OVERHEAD' || mode === 'NO_SITE') {
      canvas.setPaint({ color: t.dim, line_width: px(2) })
      canvas.strokeCircle({ center_x: px(AX), center_y: px(cy), radius: px(56), color: t.dim })
      star = [AX, cy]
    } else {
      // A north-up dial: the core's fixed direction on a map, not the watch's heading.
      const r = 62
      canvas.setPaint({ color: t.dim, line_width: px(2) })
      canvas.strokeCircle({ center_x: px(AX), center_y: px(cy), radius: px(r), color: t.dim })
      canvas.drawCircle({
        center_x: px(AX + r * Math.sin(azDeg * D2R)), center_y: px(cy - r * Math.cos(azDeg * D2R)), radius: px(9), color: t.core,
      })
    }
    showTarget(!!star)
    if (star) moveTarget(star[0], star[1])
  }

  function setNote(a, b) {
    note[0].set(a || '')
    note[1].set(b || '')
  }

  return {
    drag,
    /**
     * v: view from the model. x: { azDeg, sub, action, hint, detail, keys } where keys shows the demo turn buttons,
     * detail is null or
     * { big, sub, rows }, hint is null or two lines, action is the main button text or ''.
     */
    render(v, x) {
      const name = demo && v.mode !== 'DEMO' ? 'DEMO · ' + v.label : v.label
      setLabel(name, tones[v.tone])
      const d = x.detail
      for (let i = 0; i < 3; i++) rows[i].set(d && d.rows[i] ? d.rows[i] : '')
      const guide = v.guiding && !d
      showArrow(guide)
      if (guide && last.angle !== v.arrowDeg) {
        last.angle = v.arrowDeg
        arrow.setProperty(prop.MORE, {
          x: px(AX - 100), y: px(AY - 100), w: px(200), h: px(200),
          pos_x: 0, pos_y: 0, center_x: px(100), center_y: px(100), angle: v.arrowDeg, src: img('arrow', red),
        })
      }
      if (d) {
        if (last.scene !== 'detail') wipe()
        showDial(false)
        last.scene = 'detail'
        showTarget(false)
      } else if (guide) drawArc(v.aligned && Math.abs(v.turn) < 3 ? 0 : v.turn)
      else drawPictogram(v.mode, x.azDeg)

      big.set(d ? d.big : v.big, t.text, d || !v.guiding ? 46 : 60)
      const s = d ? d.sub : x.sub || v.sub
      const roomy = d || !v.guiding
      sub.set(roomy ? '' : s, t.muted)
      wideSub.set(roomy ? s : '', t.muted)

      const act = d ? '' : x.action
      if (last.action !== act) {
        last.action = act
        if (act) mainBtn.setProperty(prop.TEXT, act)
      }
      showBtn(!!act)
      turnKeys(!act && v.mode === 'DEMO' && x.keys)
      if (act) setNote()
      else if (d) setNote('Tap to close')
      else if (x.hint) setNote(x.hint[0], x.hint[1])
      else setNote(v.note || 'Tap for details', v.note2)
    },
  }
}

function drawStar(canvas, s) {
  canvas.drawCircle({ center_x: px(s.x), center_y: px(s.y), radius: px(s.r), color: s.c })
}

/** Sparse decorative stars, the same every time. They carry no direction. */
function starField(t) {
  const dotLine = 76 + OY / 2
  const out = []
  let seed = 77
  const rnd = () => (seed = (seed * 1103 + 12345) % 65521) / 65521
  while (out.length < 40) {
    const x = 20 + rnd() * 440
    const y = 60 + rnd() * (H - 90)
    const s = { x, y, r: rnd() > 0.85 ? 1.8 : 1.1, c: rnd() > 0.6 ? t.muted : t.dim }
    if (Math.abs(x - 240) > halfWidthAt(y, 14)) continue
    // No specks behind letters.
    if (y > BIG.y && y < NOTE_Y + 50 && Math.abs(x - 240) < 196) continue
    if (Math.abs(x - 240) < 120 && Math.abs(y - dotLine) < 24) continue
    s.inBox = x > BOX.x - 3 && x < BOX.x + BOX.w + 3 && y > BOX.y - 3 && y < BOX.y + BOX.h + 3
    out.push(s)
  }
  return out
}
