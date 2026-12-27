import { Time } from '@zos/sensor'

// Real UTC clock and the phone-set local offset.

let time = null

function sensor() {
  if (!time) {
    try {
      time = new Time()
    } catch (e) {
      time = null
    }
  }
  return time
}

export function nowUtc() {
  return Date.now()
}

// Current local offset in minutes, from the watch's own wall clock, to the nearest 15 min.
export function deviceOffsetMin() {
  try {
    const t = sensor()
    const wall = Date.UTC(t.getFullYear(), t.getMonth() - 1, t.getDate(), t.getHours(), t.getMinutes(), t.getSeconds())
    const off = Math.round((wall - t.getTime()) / 900000) * 15
    // Real offsets run from -12:00 to +14:00.
    return off >= -720 && off <= 840 ? off + 0 : 0
  } catch (e) {
    return 0
  }
}
