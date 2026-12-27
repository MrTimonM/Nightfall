import { checkSensor } from '@zos/sensor'

// True only when the system says outright that this watch has no such sensor. On some watches the
// constructor works anyway. If the check itself is missing or fails, the caller just tries the sensor.
export function isAbsent(Sensor) {
  try {
    return checkSensor(Sensor) === false
  } catch (e) {
    return false
  }
}
