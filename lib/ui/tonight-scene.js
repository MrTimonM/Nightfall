// A small tracked scene, so a page can repaint itself (for example in red mode)
// without a navigation and its white flash. Coordinates are design units.
import { deleteWidget, event, widget, align, getTextLayout } from '@zos/ui'
import * as pageApi from '@zos/page'
import { W, H, ROUND, px, theme, img, background, label, image, button, create, fitSize, halfWidthAt } from './kit.js'

export const ROW_X = ROUND ? 42 : 18
export const ROW_W = W - 2 * ROW_X
const UNIT = px(1000) / 1000

/** Let touches reach the button underneath. */
export function passTouch(w) {
  if (w && typeof w.setEnable === 'function') w.setEnable(false)
  return w
}

export function onTap(w, fn) {
  w.addEventListener(event.CLICK_UP, fn)
  return w
}

/** Width of one line of text in design units. */
export function textWidth(text, size) {
  const r = getTextLayout(text, { text_size: px(size), text_width: 0, wrapped: 0 })
  return r && r.width ? Math.ceil(r.width / UNIT) : text.length * size * 0.55
}

export function createScene(red) {
  const t = theme(red)
  let items = []
  const keep = (w) => {
    items.push(w)
    return w
  }
  const s = {
    t,
    keep,
    label: (o) => keep(label(t, o)),
    image: (name, o) => keep(image({ ...o, src: img(name, red) })),
    button: (o) => keep(button(t, o)),
    rect: (o) => keep(create(null, widget.FILL_RECT, {
      x: px(o.x), y: px(o.y), w: px(o.w), h: px(o.h), radius: px(o.radius || 0), color: o.color,
    })),

    /** Single line shrunk to fit the chord at its own height. */
    fitted(o) {
      const h = o.h || Math.round(o.size * 1.3)
      const room = 2 * Math.min(halfWidthAt(o.y, 18), halfWidthAt(o.y + h, 18))
      return s.label({ ...o, h, size: fitSize(o.text, o.size, room, o.min || 20) })
    },

    /** Wrapped text. Returns the y just below it. */
    paragraph(o) {
      const size = o.size || 26
      const w = o.w || ROW_W - 20
      const r = getTextLayout(o.text, { text_size: px(size), text_width: px(w), wrapped: 1 })
      const h = Math.ceil((r && r.height ? r.height : px(size * 1.4)) / UNIT) + 6
      s.label({ x: (W - w) / 2, y: o.y, w, h, text: o.text, size, color: o.color, align: o.align, wrap: true })
      return o.y + h
    },

    /** Title with a back control, DEMO when inputs are simulated. Returns the next y. */
    header(title, demo, onBack) {
      keep(background(t))
      const size = 34
      const tw = textWidth(title, size)
      const x = Math.round((W - tw - 48) / 2)
      if (demo) s.label({ y: 16, h: 28, text: 'DEMO', size: 22, color: t.core })
      onTap(s.image('ic_back', { x, y: 52 }), onBack)
      onTap(s.label({ x: x + 48, y: 44, w: tw + 12, h: 60, text: title, size, align: align.LEFT }), onBack)
      return 112
    },

    /** "Tonight" button plus the padding a round screen needs to scroll past it. */
    footer(y, onHome) {
      s.button({ x: 130, y: y + 14, w: 220, h: 66, text: 'Tonight', onClick: onHome })
      s.rect({ x: 0, y: y + (ROUND ? 158 : 100), w: 2, h: 2, color: t.bg })
    },

    clear() {
      for (let i = items.length - 1; i >= 0; i--) deleteWidget(items[i])
      items = []
    },
  }
  return s
}

/** Go back to the top, for a page that swaps its whole content. */
export function toTop() {
  try {
    pageApi.scrollTo({ y: 0 })
  } catch (e) {}
}

export { W, H, ROUND, align }
