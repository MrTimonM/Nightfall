// A deliberately broken page: proves that the harness notices each fault.
import { createWidget, widget, event, align } from '@zos/ui'
import { Compass, Vibrator } from '@zos/sensor'
import { onDigitalCrown } from '@zos/interaction'
import { push } from '@zos/router'

Page({
  build() {
    createWidget(widget.TEXT, { x: 0, y: 0, w: 200, h: 40, text: 'corner', text_size: 24, color: 0x00ff00, align_h: align.LEFT })
    createWidget(widget.TEXT, { x: 200, y: 200, w: 100, h: 40, text: 'fits', text_size: 24, color: 0xff0000 })
    createWidget(widget.IMG, { x: 200, y: 100, src: 'not-there.png' })
    createWidget(widget.BUTTON, { x: 180, y: 300, w: 120, h: 60, radius: 30, text: 'go', normal_color: 0x300000, press_color: 0x300000, color: 0xff0000, click_func: () => push({ url: 'page/finder' }) })
    createWidget(widget.FILL_RECT, { x: 180, y: 240, w: 120, h: 50, color: 0x100000 }).addEventListener(event.CLICK_DOWN, () => nope())
    const c = new Compass()
    c.onChange(() => new Vibrator().start())
    c.start()
    setInterval(() => {}, 1000)
    onDigitalCrown({ callback() {} })
  },
})
