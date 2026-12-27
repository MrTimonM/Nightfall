// Small widget helpers shared by Live Finder and Sky Preview. Design units throughout.
import { widget, prop, align, text_style, event, getTextLayout } from '@zos/ui'
import { px, create, fitSize, image, img, button } from './kit.js'

const UNIT = px(1000) / 1000

/** Purely visual widget: let touches reach whatever is underneath. */
export function passTouch(w) {
  if (w && typeof w.setEnable === 'function') w.setEnable(false)
  return w
}

export function textWidth(text, size) {
  const r = getTextLayout(text, { text_size: px(size), text_width: 0, wrapped: 0 })
  return r && r.width ? r.width / UNIT : text.length * size * 0.55
}

/**
 * A centred single-line text that only touches the widget when something changes.
 * o: { x, y, w, h, size, min }  size is the largest size; longer texts shrink to fit w.
 */
export function textSlot(o) {
  let key = ''
  let seenLen = -1
  let size = o.size
  const base = { x: px(o.x), y: px(o.y), w: px(o.w), h: px(o.h) }
  const w = passTouch(
    create(o.parent, widget.TEXT, {
      ...base,
      text: '',
      text_size: px(o.size),
      color: o.color,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text_style: text_style.ELLIPSIS,
    }),
  )
  return {
    widget: w,
    set(text, color, max) {
      const c = color === undefined ? o.color : color
      const top = max || o.size
      const k = text + '|' + c + '|' + top
      if (k === key) return
      key = k
      // Measuring is slow, and digits share one width, so measure again only when the length changes.
      if (seenLen !== text.length * 1000 + top || text.length > 12) {
        seenLen = text.length * 1000 + top
        size = fitSize(text, top, o.w, o.min || 20)
      }
      w.setProperty(prop.MORE, { ...base, text, text_size: px(size), color: c })
    },
  }
}

/** setVisible that remembers its state. */
export function toggle(widgets) {
  let on = true
  return (want) => {
    if (on === !!want) return
    on = !!want
    for (let i = 0; i < widgets.length; i++) widgets[i].setProperty(prop.VISIBLE, on)
  }
}

/** Round control centred at (cx, cy). Give text or icon (44 unit asset). */
export function roundButton(t, o) {
  const r = o.r || 30
  const b = button(t, { x: o.cx - r, y: o.cy - r, w: r * 2, h: r * 2, text: o.text || '', size: o.size || 34, onClick: o.onClick })
  const out = [b]
  if (o.icon) out.push(passTouch(image({ x: o.cx - 22, y: o.cy - 22, src: img(o.icon, t.red) })))
  return out
}

/** Down/move/up on one widget as a drag. Survives a missing CLICK_UP. */
export function trackDrag(w, h) {
  let down = false
  let endedAt = 0
  let startX = 0
  let startY = 0
  let moved = false
  let guard = null
  const finish = (tap) => {
    if (guard) clearTimeout(guard)
    guard = null
    if (!down) return
    down = false
    endedAt = Date.now()
    if (h.end) h.end(tap && !moved)
  }
  w.addEventListener(event.CLICK_DOWN, (i) => {
    finish(false)
    down = true
    moved = false
    startX = i.x
    startY = i.y
    if (h.start) h.start(i.x / UNIT, i.y / UNIT)
  })
  w.addEventListener(event.MOVE, (i) => {
    if (!down) return
    if (guard) clearTimeout(guard)
    guard = null
    if (!moved && Math.abs(i.x - startX) + Math.abs(i.y - startY) < px(10)) return
    moved = true
    if (h.move) h.move((i.x - startX) / UNIT)
  })
  w.addEventListener(event.CLICK_UP, () => finish(true))
  // The finger may slide off the widget and come back; end the drag only if nothing follows.
  w.addEventListener(event.MOVE_OUT, () => {
    if (down && !guard) guard = setTimeout(() => finish(false), 400)
  })
  return {
    /** True while dragging and just after: the system swipe that belongs to this touch must be eaten. */
    owns: () => down || Date.now() - endedAt < 300,
    stop: () => finish(false),
  }
}
