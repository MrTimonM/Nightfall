// Shared UI kit. All coordinates are DESIGN UNITS: width is always 480.
// Round 480x480 -> H = 480. Rectangular 390x450 -> H = 554 (scale 0.8125).
import { createWidget, widget, align, text_style, prop, getTextLayout } from '@zos/ui'
import { px } from '@zos/utils'
import { getDeviceInfo, SCREEN_SHAPE_ROUND } from '@zos/device'

const info = getDeviceInfo()
export const W = 480
export const H = Math.round((info.height * 480) / info.width)
export const ROUND = info.screenShape === SCREEN_SHAPE_ROUND
export { px }

const NORMAL = {
  red: false,
  bg: 0x000000,
  navy: 0x090c1b,
  accent: 0xbfa6ff,
  accentPress: 0x9c82e0,
  onAccent: 0x000000,
  text: 0xf7f6ff,
  muted: 0xc2bbd9,
  dim: 0x5d5678,
  live: 0x91f1c6,
  core: 0xffd49a,
  panel: 0x15132a,
  panelPress: 0x26223f,
}
// Every colour in red mode is a pure red so no blue/green pixels light up.
const RED = {
  red: true,
  bg: 0x000000,
  navy: 0x0c0000,
  accent: 0xe04a43 & 0xff0000,
  accentPress: 0x900000,
  onAccent: 0x000000,
  text: 0xe00000,
  muted: 0xa00000,
  dim: 0x500000,
  live: 0xe00000,
  core: 0xe00000,
  panel: 0x1a0000,
  panelPress: 0x300000,
}

export function theme(red) {
  return red ? RED : NORMAL
}

/** Image path for the active palette. Red variants live in the red/ folder. */
export function img(name, red) {
  return (red ? 'red/' : '') + name + '.png'
}

/** Usable half-width (design units) of the screen at height y, with margin. */
export function halfWidthAt(y, margin = 16) {
  if (!ROUND) return W / 2 - margin
  const dy = Math.abs(y - 240)
  return Math.max(0, Math.sqrt(Math.max(0, 240 * 240 - dy * dy)) - margin)
}

/** Largest size <= size at which text fits maxW design units on one line. */
export function fitSize(text, size, maxW, min = 18) {
  let s = size
  while (s > min) {
    const r = getTextLayout(text, { text_size: px(s), text_width: 0, wrapped: 0 })
    if (!r || r.width <= px(maxW)) break
    s -= 2
  }
  return s
}

export function background(t, parent) {
  return create(parent, widget.FILL_RECT, { x: 0, y: 0, w: px(W), h: px(H), color: t.bg })
}

export function create(parent, type, param) {
  return parent ? parent.createWidget(type, param) : createWidget(type, param)
}

/** Centre-aligned (default) single-line text. y is the TOP of the box. */
export function label(t, o) {
  return create(o.parent, widget.TEXT, {
    x: px(o.x === undefined ? 0 : o.x),
    y: px(o.y),
    w: px(o.w === undefined ? W : o.w),
    h: px(o.h === undefined ? Math.round((o.size || 26) * 1.4) : o.h),
    text: o.text === undefined ? '' : o.text,
    text_size: px(o.size || 26),
    color: o.color === undefined ? t.text : o.color,
    align_h: o.align === undefined ? align.CENTER_H : o.align,
    align_v: align.CENTER_V,
    text_style: o.wrap ? text_style.WRAP : text_style.ELLIPSIS,
  })
}

export function setText(w, text) {
  w.setProperty(prop.TEXT, text)
}

export function setVisible(w, on) {
  w.setProperty(prop.VISIBLE, !!on)
}

export function image(o) {
  const p = { x: px(o.x), y: px(o.y), src: o.src }
  if (o.w !== undefined) p.w = px(o.w)
  if (o.h !== undefined) p.h = px(o.h)
  if (o.alpha !== undefined) p.alpha = o.alpha
  return create(o.parent, widget.IMG, p)
}

/** Rounded button. primary = accent pill with black text, else dark panel. Min height 64. */
export function button(t, o) {
  const primary = !!o.primary
  return create(o.parent, widget.BUTTON, {
    x: px(o.x),
    y: px(o.y),
    w: px(o.w),
    h: px(o.h || 64),
    radius: px(o.radius === undefined ? (o.h || 64) / 2 : o.radius),
    normal_color: primary ? t.accent : t.panel,
    press_color: primary ? t.accentPress : t.panelPress,
    text: o.text || '',
    text_size: px(o.size || 30),
    color: primary ? t.onAccent : t.text,
    click_func: o.onClick,
  })
}
