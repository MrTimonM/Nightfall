// Canvas calls in the form of the online docs, plus one call with missing arguments.
import { createWidget, widget } from '@zos/ui'
import { Compass, Vibrator, checkSensor } from '@zos/sensor'

Page({
  build() {
    const c = createWidget(widget.CANVAS, { x: 0, y: 0, w: 480, h: 480 })
    c.setPaint({ color: 0xff0000, line_width: 4 })
    c.drawRect({ x1: 100, y1: 120, x2: 140, y2: 150, color: 0xff0000 })
    c.strokeRect({ x1: 200, y1: 120, x2: 240, y2: 150 })
    c.strokeArc({ center_x: 240, center_y: 240, radius_x: 50, radius_y: 60, start_angle: -90, end_angle: 0, color: 0xff0000 })
    c.drawCircle({ center_x: 10, center_y: 10 })
    getApp().globalData.sensors = [checkSensor(Compass), checkSensor(Vibrator)]
  },
})
