import { onDigitalCrown, offDigitalCrown, KEY_HOME } from '@zos/interaction'

// Crown rotation as whole steps: +1 clockwise (forward), -1 counterclockwise (back).
// The system reports degrees, positive counterclockwise.

const DEG_PER_STEP = 15
const MAX_STEPS = 6 // per event, so one fast spin cannot flood the caller

let handler = null

export function onCrown(cb) {
  offCrown()
  let acc = 0
  const mine = (key, degree) => {
    if (handler !== mine || key !== KEY_HOME || typeof degree !== 'number' || !isFinite(degree)) return
    const turn = -degree
    if (turn * acc < 0) acc = 0 // direction changed: respond at once
    acc += turn
    let n = Math.min(MAX_STEPS, Math.floor(Math.abs(acc) / DEG_PER_STEP))
    if (!n) return
    const dir = acc > 0 ? 1 : -1
    acc %= DEG_PER_STEP
    while (n-- > 0 && handler === mine) cb(dir)
  }
  handler = mine
  try {
    onDigitalCrown({ callback: mine })
  } catch (e) {
    handler = null
  }
}

export function offCrown() {
  if (!handler) return
  handler = null
  try {
    offDigitalCrown()
  } catch (e) {}
}
