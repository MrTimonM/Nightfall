import { Compass } from '@zos/sensor'
import { isAbsent } from './sensor-check.js'

// Compass adapter. Reports the raw angle of the 12 o'clock edge; see headingReference() in
// lib/logic/declination.js for turning it into a true heading.
//
// The sensor only reports changes, so a watch held perfectly still goes quiet. A heartbeat re-reads
// it so callers can tell "still" from "stopped". After TRUST_MS without a change event the heading is
// reported as null, because a sensor that has died looks the same as one that is not moving.

const BEAT_MS = 500
const TRUST_MS = 10000

export function createCompass(opts) {
  const onReading = opts && opts.onReading
  let sensor = null
  let timer = null
  let running = false
  let lastEvent = null
  try {
    if (!isAbsent(Compass)) sensor = new Compass()
  } catch (e) {
    sensor = null
  }

  function read(trusted) {
    let calibrated = false
    let headingDeg = null
    try {
      calibrated = sensor.getStatus() === true
      const a = sensor.getDirectionAngle()
      if (trusted && calibrated && typeof a === 'number' && a >= 0 && a <= 360) headingDeg = a === 360 ? 0 : a
    } catch (e) {
      calibrated = false
      headingDeg = null
    }
    if (typeof onReading === 'function') onReading({ headingDeg, calibrated, tMs: Date.now() })
  }

  function onChange() {
    if (!running) return
    lastEvent = Date.now()
    read(true)
  }

  function beat() {
    if (!running) return
    const age = lastEvent === null ? Infinity : Date.now() - lastEvent
    read(age >= 0 && age <= TRUST_MS)
  }

  function release() {
    running = false
    lastEvent = null
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    if (!sensor) return
    try {
      sensor.offChange(onChange)
    } catch (e) {}
    try {
      sensor.stop()
    } catch (e) {}
  }

  return {
    get available() {
      return sensor !== null
    },
    // Returns whether the compass is running.
    start() {
      if (!sensor) return false
      if (running) return true
      running = true
      try {
        sensor.onChange(onChange)
        sensor.start()
      } catch (e) {
        release()
        sensor = null
        return false
      }
      timer = setInterval(beat, BEAT_MS)
      return true
    },
    stop() {
      if (running) release()
    },
  }
}
