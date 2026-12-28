/**
 * Works out whether a temperature sensor can still be trusted.
 *
 * A plug shown as a heater or cooler reads a saved temperature. When the sensor
 * runs out of battery that value stays as it was, and a heater went on for ever
 * trying to warm a room that never seemed to get warmer.
 *
 * A temperature that stays the same is no reason to doubt a sensor. So what the
 * hub says about the sensor counts first, and the time limit is only for when
 * nobody says anything.
 *
 * This mirrors the same file in homebridge-govee.
 */

// How long a sensor can go without any sign of life. Turning a heater off by
// mistake corrects itself, as the room then cools and the temperature changes
const SENSOR_MAX_AGE_MS = 2 * 60 * 60 * 1000

/**
 * Remember that a device sent something itself just now.
 *
 * @param {Map} [reports] what is known so far, by device id
 * @param {string} id the device it came from
 */
export function noteSensorHeard(reports, id) {
  // It is there, whatever the hub said before. The next poll says so too
  reports?.set(id, {
    ...reports.get(id),
    heardAt: Date.now(),
    online: undefined,
  })
}

/**
 * Remember what a poll of the hub says about a sensor on it.
 *
 * The hub goes on repeating the last reading of a sensor that is gone, so a
 * reading alone does not count, only its status or a new time on the reading.
 *
 * @param {Map} [reports] what is known so far, by device id
 * @param {object} subdevice an entry in the hub's list
 */
export function noteHubStatus(reports, subdevice) {
  if (!reports) {
    return
  }
  const report = {
    ...reports.get(subdevice.id),
  }
  const readingTime = Object.values(subdevice).find(value => value?.latestTime)?.latestTime

  // Only compared with the one before, as the clock of a hub can be wrong
  if (report.readingTime && readingTime && readingTime !== report.readingTime) {
    report.heardAt = Date.now()
  }
  report.readingTime = readingTime ?? report.readingTime

  if (subdevice.status === 1) {
    report.online = true
    report.heardAt = Date.now()
  } else if (subdevice.status === 2) {
    report.online = false
  }
  reports.set(subdevice.id, report)
}

/**
 * @param {object} [report] what is remembered about the sensor
 * @param {number} changedAt when its temperature last changed
 * @returns {boolean} whether its last temperature can still be used
 */
export function isSensorLive(report, changedAt) {
  return report?.online !== false
    && Date.now() - Math.max(report?.heardAt || 0, changedAt) < SENSOR_MAX_AGE_MS
}
