import { Vibrator, VIBRATOR_SCENE_SHORT_MIDDLE } from '@zos/sensor'

let vibrator = null

// One short pulse. The caller checks settings.haptics.
export function pulse() {
  try {
    if (!vibrator) vibrator = new Vibrator()
    vibrator.stop()
    vibrator.start({ mode: VIBRATOR_SCENE_SHORT_MIDDLE })
  } catch (e) {}
}

export function stopHaptics() {
  try {
    if (vibrator) vibrator.stop()
  } catch (e) {}
  vibrator = null
}
