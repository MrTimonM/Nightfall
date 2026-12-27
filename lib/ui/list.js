// Scrolling pages on the native SCROLL_LIST. The system draws and recycles the rows, so scrolling stays
// smooth; a page made of many separate widgets does not. Coordinates are design units.
//
// Rows: { icon?, label, sub?, value?, valueW?, onClick }
//       { night: date, main, detail, onClick }
//       { site: name, lines: [text] }
//       { note: text, size?, color?: 'muted' | 'accent' | 'core' }
//       { button: text, primary?, onClick }
import { createWidget, deleteWidget, widget, prop, align, text_style, getTextLayout } from '@zos/ui'
import { H, ROUND, px, theme, img, background, fitSize } from './kit.js'
import { textWidth, ROW_X, ROW_W } from './tonight-scene.js'

const GAP = 10
const NOTE_W = ROW_W - 36
const UNIT = px(1000) / 1000

function textHeight(text, size) {
  const r = getTextLayout(text, { text_size: px(size), text_width: px(NOTE_W), wrapped: 1 })
  return Math.ceil((r && r.height ? r.height : px(size * 1.4)) / UNIT) + 8
}

const view = (key, x, y, w, h, size, color, side, wrap) => ({
  key, x: px(x), y: px(y), w: px(w), h: px(h), text_size: px(size), color,
  align_h: side === undefined ? align.CENTER_H : side, align_v: align.CENTER_V,
  text_style: wrap ? text_style.WRAP : text_style.ELLIPSIS,
})

// Everything about a row that the native list fixes per type: { id, h, bg, press, texts(t), icon }
function shape(row) {
  const L = align.LEFT
  if (row.header !== undefined) {
    const tw = textWidth(row.header, 34)
    const x = Math.round((ROW_W - tw - 48) / 2)
    return {
      id: 'header' + row.header, h: 100, icon: [x, 52],
      texts: (t) => [
        view('demo', 0, 16, ROW_W, 28, 22, t.core),
        view('label', x + 48, 44, tw + 12, 60, 34, t.text, L),
      ],
    }
  }
  if (row.tail) return { id: 'tail', h: 16, texts: () => [] }
  if (row.note !== undefined) {
    const size = row.size || 24
    const h = textHeight(row.note, size)
    const color = row.color || 'muted'
    return { id: 'note' + h + '-' + size + color, h, texts: (t) => [view('note', 18, 0, NOTE_W, h, size, t[color], undefined, true)] }
  }
  if (row.site !== undefined) {
    const size = fitSize(row.site, 38, ROW_W - 20, 24)
    const n = row.lines.length
    return {
      id: 'site' + size + '-' + n, h: 52 + 34 * n,
      texts: (t) => [view('site', 0, 0, ROW_W, 48, size, t.text)]
        .concat(row.lines.map((_, i) => view('line' + i, 0, 48 + 34 * i, ROW_W, 34, 25, t.muted))),
    }
  }
  if (row.button !== undefined) {
    const main = !!row.primary
    return {
      id: 'button' + main, h: 72, bg: main ? 'accent' : 'panel', press: true,
      texts: (t) => [view('button', 0, 0, ROW_W, 72, 30, main ? t.onAccent : t.text)],
    }
  }
  if (row.night !== undefined) {
    return {
      id: 'night', h: 122, bg: 'panel', press: true,
      texts: (t) => [
        view('night', 28, 10, ROW_W - 56, 32, 23, t.accent, L),
        view('main', 28, 40, ROW_W - 56, 44, 35, t.text, L),
        view('detail', 28, 83, ROW_W - 56, 32, 23, t.muted, L),
      ],
    }
  }
  const h = row.sub ? 84 : 76
  const left = row.icon ? 80 : 28
  const valueW = row.value === undefined ? 0 : row.valueW || 70
  const w = ROW_W - 24 - left - valueW
  return {
    id: 'row' + [!!row.icon, !!row.sub, valueW], h, bg: 'panel', press: true, icon: row.icon ? [20, (h - 44) / 2] : null,
    texts: (t) => (row.sub
      ? [view('label', left, 8, w, 38, 29, t.text, L), view('sub', left, 44, w, 32, 23, t.muted, L)]
      : [view('label', left, 0, w, h, 30, t.text, L)])
      .concat(valueW ? [view('value', ROW_W - 24 - valueW, 0, valueW, h, 27, t.accent, align.RIGHT)] : []),
  }
}

// Each shape becomes two native types, normal and red, so red mode can switch without a rebuild.
function config(s, typeId, red) {
  const t = theme(red)
  const texts = s.texts(t)
  const images = s.icon ? [{ key: 'src', x: px(s.icon[0]), y: px(s.icon[1]), w: px(44), h: px(44) }] : []
  return {
    type_id: typeId, item_height: px(s.h), item_bg_color: s.bg ? t[s.bg] : t.bg, item_bg_radius: s.bg ? px(34) : 0,
    item_press_effect: !!s.press,
    text_view: texts, text_view_count: texts.length, image_view: images, image_view_count: images.length,
  }
}

export function createList() {
  let back = null
  let list = null
  let ids = {} // shape id -> type id of its normal version; the red one follows it
  let rows = []
  let red = false

  function data(row) {
    const d = {}
    for (const k in row) if (typeof row[k] === 'string') d[k] = row[k]
    if (row.header !== undefined) d.label = row.header
    if (row.lines) row.lines.forEach((v, i) => (d['line' + i] = v))
    if (row.icon) d.src = img(row.icon, red)
    return d
  }

  function content(shapes) {
    const types = shapes.map((s, i) => ({ start: i, end: i, type_id: ids[s.id] + (red ? 1 : 0) }))
    return {
      data_array: rows.map(data), data_count: rows.length,
      data_type_config: types, data_type_config_count: types.length,
    }
  }

  function drop() {
    if (list) deleteWidget(list)
    if (back) deleteWidget(back)
    back = list = null
    ids = {}
  }

  const api = {
    /** o = { title, demo, red, rows, onBack }. keep: stay at the same place. */
    show(o, keep) {
      red = !!o.red
      rows = [{ header: o.title, demo: o.demo ? 'DEMO' : '', icon: 'ic_back', onClick: o.onBack }].concat(o.rows, ROUND ? [] : { tail: true }) // round screens get their end margin from the system
      const shapes = rows.map(shape)
      if (list && keep && shapes.every((s) => ids[s.id])) {
        list.setProperty(prop.UPDATE_DATA, { ...content(shapes), on_page: 1 })
        return
      }
      drop()
      const types = []
      for (const s of shapes) {
        if (ids[s.id]) continue
        ids[s.id] = types.length + 1
        types.push(config(s, types.length + 1, false))
        types.push(config(s, types.length + 1, true))
      }
      back = background(theme(red))
      list = createWidget(widget.SCROLL_LIST, {
        x: px(ROW_X), y: 0, w: px(ROW_W), h: px(H), item_space: px(GAP),
        item_config: types, item_config_count: types.length, ...content(shapes),
        item_click_func: (l, i) => {
          const r = rows[i]
          if (r && r.onClick) r.onClick()
        },
      })
    },

    /** Change texts of one row; index counts from the first row given to show(). */
    update(index, patch) {
      if (!list) return
      const i = index + 1
      rows[i] = Object.assign({}, rows[i], patch)
      list.setProperty(prop.UPDATE_ITEM, { index: i, item_data: data(rows[i]) })
    },

    clear() {
      drop()
      rows = []
    },
  }
  return api
}

