import { Gyroscope } from '@zos/sensor'
import { isAbsent } from './sensor-check.js'

// Turning the watch while it lies flat, from the gyroscope. Demo mode uses this to steer the
// simulated heading; live guidance uses the compass, because a gyroscope has no idea where north is.
//
// The z axis points up out of the screen and rotation follows the right-hand rule, in degrees per
// second, so a clockwise (right) turn is negative and must increase the heading.

const NOISE_DPS = 1.5 // a resting sensor is never exactly zero
const MAX_GAP_MS = 250 // after a longer pause the turn in between is unknown, so it is skipped

export function createTurnSensor(opts) {
  const onTurn = opts && opts.onTurn
  let sensor = null
  let running = false
  let lastMs = null
  let seen = false
  try {
    if (!isAbsent(Gyroscope)) sensor = new Gyroscope()
  } catch (e) {
    sensor = null
  }

  function onChange() {
    if (!running) return
    let z
    try {
      z = sensor.getCurrent().z
    } catch (e) {
      return
    }
    if (typeof z !== 'number' || !isFinite(z)) return
    seen = true
    const now = Date.now()
    const dt = lastMs === null ? 0 : now - lastMs
    lastMs = now
    if (dt <= 0 || dt > MAX_GAP_MS || Math.abs(z) < NOISE_DPS) return
    if (typeof onTurn === 'function') onTurn((-z * dt) / 1000)
  }

  function release() {
    running = false
    lastMs = null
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
    /** True once a real reading has arrived. */
    get working() {
      return seen
    },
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
      return true
    },
    stop() {
      if (running) release()
    },
  }
}
