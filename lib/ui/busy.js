// Waiting screen: icon, title, a bar sliding along a track, a hint and Cancel.
// The scene must be new and empty. Call stop() before clearing it.
import { prop } from '@zos/ui'
import { H, ROUND, W, px, background, setText } from './kit.js'

const BAR = { w: 300, h: 14, seg: 104 }
const LOOP = 2200
const FRAME = 40

export function drawBusy(s, o) {
  const top = ROUND ? 0 : Math.round((H - 480) / 2)
  const x = (W - BAR.w) / 2
  const y = top + 218
  s.keep(background(s.t))
  if (o.demo) s.label({ y: 24, h: 28, text: 'DEMO', size: 22, color: s.t.core })
  s.image(o.icon, { x: (W - 44) / 2, y: top + 82 })
  const title = s.fitted({ y: top + 136, h: 52, text: o.title, size: 38 })
  s.rect({ x, y, w: BAR.w, h: BAR.h, radius: BAR.h / 2, color: s.t.panelPress })
  const bar = s.rect({ x, y, w: BAR.seg, h: BAR.h, radius: BAR.h / 2, color: s.t.live })
  const hint = s.fitted({ y: top + 250, h: 36, text: o.hint, size: 26, color: s.t.muted })
  const status = s.label({ y: top + 286, h: 34, text: '', size: 25, color: s.t.muted })
  const cancel = s.button({ x: 130, y: top + 340, w: 220, h: 68, text: 'Cancel', onClick: o.onCancel })

  const place = (left, w) => bar.setProperty(prop.MORE, {
    x: px(left), y: px(y), w: px(w), h: px(BAR.h), radius: px(BAR.h / 2), color: s.t.live,
  })
  const began = Date.now()
  let timer = setInterval(() => {
    const e = (1 - Math.cos((((Date.now() - began) % LOOP) / LOOP) * 2 * Math.PI)) / 2
    place(x + (BAR.w - BAR.seg) * e, BAR.seg)
  }, FRAME)

  const api = {
    status: (text) => setText(status, text),
    stop() {
      if (timer !== null) clearInterval(timer)
      timer = null
    },
    /** Full bar and a closing message. */
    done(text, detail) {
      api.stop()
      place(x, BAR.w)
      setText(title, text)
      setText(hint, detail)
      setText(status, '')
      cancel.setProperty(prop.VISIBLE, false)
    },
  }
  return api
}
