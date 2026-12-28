import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceTypes from '../lib/device/index.js'
import platformLang from '../lib/utils/lang-en.js'
import { makeAccessory, makePlatform } from './harness.js'

/**
 * A plug shown as a heater or cooler works on the saved temperature of another
 * device. When that sensor's battery ran out, the last value stayed as it was
 * and the plug stayed on without end.
 *
 * This mirrors the same test in homebridge-govee.
 */

const HUB = '000000000000000000000000abcdef02'
const THERMOSTAT = '000000000000000000000000abcdef03'
const SENSOR = '120000000001'
const HOUR = 60 * 60 * 1000

const KINDS = [
  { name: 'heater', handler: 'deviceHeaterSingle', needsIt: 18 },
  { name: 'cooler', handler: 'deviceCoolerSingle', needsIt: 22 },
]

const running = []

/** A plug with its tile on, in a room that needs it, and a real hub with the sensor it reads */
function build({ name, handler, needsIt }, { source = SENSOR, stored = true } = {}) {
  const sent = []
  const saved = new Map()
  if (stored) {
    saved.set(`${source}_temp`, needsIt)
  }
  // What the hub answers a poll with, or nothing when it cannot be reached
  const hubList = { value: undefined }
  const platform = makePlatform({
    sensorReports: new Map(),
    storageClientData: true,
    storageData: {
      getItem: async key => saved.get(key),
      setItem: async () => {},
    },
    sendUpdate: async (accessory, { namespace, payload }) => {
      if (namespace !== 'Appliance.System.All') {
        sent.push((payload.togglex || payload.toggle).onoff)
        return {}
      }
      if (accessory.context.serialNumber === HUB) {
        if (!hubList.value) {
          throw new Error('no answer')
        }
        return {
          data: {
            payload: {
              all: {
                digest: {
                  hub: { subdevice: hubList.value },
                },
              },
            },
          },
        }
      }
      return {
        data: { payload: {} },
      }
    },
  })

  const accessory = makeAccessory('MSS310', {
    cacheTarget: 20,
    cacheType: name,
    options: { temperatureSource: source },
  })
  const service = accessory.addService('HeaterCooler')
  service.updateCharacteristic('Active', 1)
  const device = new deviceTypes[handler](platform, accessory)

  const hubAcc = makeAccessory('Hub', { serialNumber: HUB })
  const hub = new deviceTypes.deviceHubMain(platform, hubAcc)
  running.push(accessory, hubAcc)

  return {
    accessory,
    device,
    hub,
    platform,
    sent,
    // The hub keeps the last reading, also for a sensor that is gone
    hubSays: (status, latestTime = 1700000000) => {
      hubList.value = [
        {
          id: SENSOR,
          status,
          ms100: { latestTime, latestTemperature: needsIt * 10 },
        },
      ]
    },
    hubGone: () => {
      hubList.value = undefined
    },
    setTemp: value => saved.set(`${source}_temp`, value),
  }
}

// Lets time go by, with something happening every ten minutes
async function wait(ms, update = () => {}) {
  for (let passed = 0; passed < ms; passed += 600000) {
    update()
    await vi.advanceTimersByTimeAsync(600000)
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  running.splice(0).forEach((accessory) => {
    clearInterval(accessory.refreshInterval)
    clearInterval(accessory.powerInterval)
  })
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe.each(KINDS)('a plug shown as a $name', (kind) => {
  it('is turned off when its sensor goes offline, and on when it is back', async () => {
    const { accessory, hubSays, sent } = build(kind)
    hubSays(1)
    await wait(600000)
    expect(sent).toEqual([1])

    hubSays(2)
    await wait(HOUR)
    expect(sent).toEqual([1, 0])

    // Said once, and not on every check
    expect(accessory.logWarn.messages().filter(line => line === platformLang.tempSourceLost)).toHaveLength(1)

    hubSays(1)
    await wait(600000)
    expect(sent).toEqual([1, 0, 1])
    expect(accessory.log.messages()).toContain(platformLang.tempSourceBack)
  })

  it('stays on for a steady temperature from a sensor that is online', async () => {
    const { hubSays, sent } = build(kind)
    hubSays(1)
    await wait(4 * HOUR)

    expect(sent).toEqual([1])
  })

  it('stays on for a steady temperature with a new time on each reading', async () => {
    const { hubSays, sent } = build(kind)
    let time = 1700000000
    await wait(4 * HOUR, () => hubSays(undefined, time += 600))

    expect(sent).toEqual([1])
  })

  it.each([
    {
      name: 'MS100',
      payload: {
        tempHum: [
          { id: SENSOR, latestTemperature: kind.needsIt * 10 },
        ],
      },
    },
    {
      name: 'MS130',
      payload: {
        latest: [
          {
            subId: SENSOR,
            data: {
              temp: [
                { value: kind.needsIt * 100 },
              ],
            },
          },
        ],
      },
    },
    {
      name: 'valve',
      payload: {
        temperature: [
          { id: SENSOR, room: kind.needsIt * 10 },
        ],
      },
    },
  ])('stays on for a steady temperature that a $name sends itself', async ({ payload }) => {
    const { hub, sent } = build(kind)
    await wait(4 * HOUR, () => hub.receiveUpdate({ payload }))

    expect(sent).toEqual([1])
  })

  it.each([
    'deviceThermostat',
    'deviceThermostatMts215',
    'deviceThermostatMts300',
  ])('stays on for a steady temperature while a %s answers', async (handler) => {
    const { platform, sent } = build(kind, { source: THERMOSTAT })
    const thermostat = makeAccessory('Thermostat', { serialNumber: THERMOSTAT })
    const control = new deviceTypes[handler](platform, thermostat)
    running.push(thermostat)
    await wait(4 * HOUR, () => control.applyUpdate({}))

    expect(sent).toEqual([1])
  })

  it('is turned off when the hub only repeats an old reading', async () => {
    const { hubSays, sent } = build(kind)
    hubSays(undefined)
    await wait(3 * HOUR)

    expect(sent).toEqual([1, 0])
  })

  it('is turned off when the hub cannot be reached for two hours', async () => {
    const { hubGone, hubSays, sent } = build(kind)
    hubSays(1)
    await wait(HOUR)
    hubGone()
    await wait(HOUR)
    expect(sent).toEqual([1])

    await wait(2 * HOUR)
    expect(sent).toEqual([1, 0])
  })

  it('stays on while the temperature of a sensor from another plugin changes', async () => {
    const { sent, setTemp } = build(kind, { source: 'AA:BB:CC:DD:EE:FF:00:11' })
    let step = 0
    await wait(6 * HOUR, () => setTemp(kind.needsIt + (step++ % 2) / 10))

    expect(sent).toEqual([1])
  })

  it('is not turned on without any temperature', async () => {
    const { device, sent } = build(kind, { stored: false })
    await vi.advanceTimersByTimeAsync(6000)
    const tapped = device.internalStateUpdate(1)
    await vi.advanceTimersByTimeAsync(1000)
    await tapped

    expect(sent).not.toContain(1)
  })

  it('is not turned on from its tile while the sensor is offline', async () => {
    const { device, hubSays, sent } = build(kind)
    hubSays(2)
    await wait(600000)
    sent.length = 0
    const tapped = Promise.all([
      device.internalStateUpdate(1),
      device.internalTargetTempUpdate(kind.name === 'heater'
        ? 25
        : 15),
    ])
    await vi.advanceTimersByTimeAsync(2000)
    await tapped

    expect(sent).not.toContain(1)
  })
})
