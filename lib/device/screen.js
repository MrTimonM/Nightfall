import {
  setPageBrightTime, resetPageBrightTime, pauseDropWristScreenOff, resetDropWristScreenOff,
} from '@zos/display'

let held = false

// Keep the screen on for up to ms, also while the wrist is lowered.
export function keepAwake(ms) {
  const t = Math.round(Math.min(2147483000, Math.max(1000, ms > 0 ? ms : 60000)))
  held = true
  try {
    setPageBrightTime({ brightTime: t })
  } catch (e) {}
  try {
    pauseDropWristScreenOff({ duration: t })
  } catch (e) {}
}

export function releaseAwake() {
  if (!held) return
  held = false
  try {
    resetPageBrightTime()
  } catch (e) {}
  try {
    resetDropWristScreenOff()
  } catch (e) {}
}
