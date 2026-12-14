import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { readingsFrom } from '../lib/device/hub-main.js'
import platformConsts from '../lib/utils/constants.js'

/**
 * A hub sub-device only reaches Homebridge if its model is in `hubSub` AND the
 * dispatch switch in platform.js has a case for it. Miss either half and the
 * owner gets a "device not supported" warning and no accessory — which is how
 * the MA151 was reported (#803).
 *
 * These two lists live a long way apart in the source, so this pins them
 * together rather than trusting they stay in step.
 */
const platformSource = readFileSync(
  fileURLToPath(new URL('../lib/platform.js', import.meta.url)),
  'utf8',
)

// The `case 'XXX':` labels inside the sub-device dispatch switch.
function dispatchedModels() {
  const start = platformSource.indexOf('switch (subdeviceObj.model)')
  expect(start).toBeGreaterThan(-1)
  const end = platformSource.indexOf('\n            }', start)
  const block = platformSource.slice(start, end)
  return [
    ...block.matchAll(/case '([^']+)':/g),
  ].map(m => m[1])
}

// The handler each `case 'XXX':` label builds, read from the group it sits in
function handlerFor(model) {
  const start = platformSource.indexOf('switch (subdeviceObj.model)')
  const end = platformSource.indexOf('\n            }', start)
  const group = platformSource.slice(start, end)
    .split('break')
    .find(chunk => chunk.includes(`case '${model}':`))
  return group?.match(/deviceTypes\.(\w+)/)?.[1]
}

/**
 * Models declared supported but with no case in the dispatch switch.
 *
 * These fall through to `default`, which happens AFTER the accessory has been
 * added — so the owner would get an accessory with no services that never
 * receives an update. MS130/MS130H sat here until #803; the list is kept (and
 * asserted empty) so the next one cannot slip in unnoticed.
 */
const KNOWN_UNDISPATCHED = []

describe('hub sub-device models', () => {
  it('every supported model has a handler to dispatch to', () => {
    const dispatched = dispatchedModels()
    const missing = platformConsts.models.hubSub.filter(model => !dispatched.includes(model))
    expect(missing).toEqual(KNOWN_UNDISPATCHED)
  })

  it('every dispatched model is declared supported', () => {
    // The reverse gap is just as bad: a case nothing can ever reach, because
    // the supported-models check rejects it first.
    const undeclared = dispatchedModels().filter(model => !platformConsts.models.hubSub.includes(model))
    expect(undeclared).toEqual([])
  })

  it('includes the MA151 that pairs with the MSH450 hub (#803)', () => {
    expect(platformConsts.models.hubSub).toContain('MA151')
    expect(dispatchedModels()).toContain('MA151')
  })

  it('builds the MS405 as a leak sensor, the same as the MS400', () => {
    expect(platformConsts.models.hubSub).toContain('MS405')
    expect(handlerFor('MS405')).toBe('deviceHubLeak')
    expect(handlerFor('MS400')).toBe('deviceHubLeak')
  })

  it('builds the MS100FH as a temperature and humidity sensor, the same as the MS100F', () => {
    expect(platformConsts.models.hubSub).toContain('MS100FH')
    expect(handlerFor('MS100FH')).toBe('deviceHubSensor')
  })

  it('dispatches the MS130 temperature sensors (#803)', () => {
    // Listed as supported since before #803 but with no case, so an owner got
    // an accessory that did nothing at all.
    expect(dispatchedModels()).toContain('MS130')
    expect(dispatchedModels()).toContain('MS130H')
  })
})

/**
 * Recognising a model only gets an accessory built. It also has to receive the
 * hub's readings, and those can arrive wrapped in an object named after the
 * model, like `ms100` on an MS100. Keying on one name would miss a new model
 * that uses the same fields. (The MS130 uses `tempHumi` instead, which is
 * tested in hub-sensor-state.test.js.)
 */
describe('finding a sub-device\'s readings in the hub digest', () => {
  it('finds them under the MS100 key', () => {
    const subdevice = {
      id: '01',
      ms100: { latestTemperature: 213, latestHumidity: 455, voltage: 2800 },
    }
    expect(readingsFrom(subdevice)).toEqual(subdevice.ms100)
  })

  it('finds them under a model key it has never seen', () => {
    const subdevice = {
      id: '02',
      ms999: { latestTemperature: 197, latestHumidity: 501, voltage: 2750 },
    }
    expect(readingsFrom(subdevice)).toEqual(subdevice.ms999)
  })

  it('ignores a sub-device that reports no readings', () => {
    expect(readingsFrom({ id: '03', status: 2 })).toBeUndefined()
    expect(readingsFrom({
      id: '04',
      mst: { onoff: 1, voltage: 2900 },
    })).toBeUndefined()
    expect(readingsFrom(undefined)).toBeUndefined()
  })
})
