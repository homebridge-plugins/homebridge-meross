import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceCoolerSingle from '../lib/device/cooler-single.js'
import deviceHeaterSingle from '../lib/device/heater-single.js'
import { makeAccessory, makePlatform } from './harness.js'

/**
 * A plug shown as a heater or a cooler. After a restart the plugin always
 * thought the plug was off, so a heater that was still on was not turned off
 * with its tile: Home showed it off while it went on heating.
 *
 * This mirrors the same test in homebridge-govee.
 */

const SOURCE = 'AA:BB:CC:DD:EE:FF:00:11'

const KINDS = [
  {
    name: 'heater',
    Handler: deviceHeaterSingle,
    runningState: 2,
    // The target is 20, so this room needs the plug and that one does not
    needsIt: 18,
    hadEnough: 22,
  },
  {
    name: 'cooler',
    Handler: deviceCoolerSingle,
    runningState: 3,
    needsIt: 22,
    hadEnough: 18,
  },
]

const running = []

/**
 * The tile as Homebridge brings it back after a restart, with `temp` as the
 * last temperature the sensor saved. `plug.onoff` is what a poll says.
 */
function restore({ name, Handler }, { active = 1, currentState = 0, temp }) {
  const sent = []
  const room = { temp }
  const plug = { failing: false, onoff: 0, offline: false }
  const platform = makePlatform({
    storageClientData: true,
    storageData: {
      getItem: async key => (key === `${SOURCE}_temp`
        ? room.temp
        : undefined),
      setItem: async () => {},
    },
    sendUpdate: async (_accessory, { namespace, payload }) => {
      if (namespace === 'Appliance.System.All') {
        if (plug.offline) {
          throw new Error('no answer')
        }
        return {
          data: {
            payload: {
              all: {
                digest: {
                  togglex: [
                    { channel: 0, onoff: plug.onoff },
                  ],
                },
              },
            },
          },
        }
      }
      sent.push(payload.togglex ? payload.togglex.onoff : 'wrong command')
      if (plug.failing) {
        throw new Error('device offline')
      }
      return {}
    },
  })
  const accessory = makeAccessory('MSS310', {
    cacheTarget: 20,
    cacheType: name,
    options: { temperatureSource: SOURCE },
  })
  const service = accessory.addService('HeaterCooler')
  service.updateCharacteristic('Active', active)
  service.updateCharacteristic('CurrentHeaterCoolerState', currentState)
  service.updateCharacteristic('CurrentTemperature', temp)
  const device = new Handler(platform, accessory)
  running.push(accessory)
  return {
    device,
    plug,
    room,
    sent,
    tapActive: value => service.getCharacteristic('Active').setHandler(value),
    active: () => service.getCharacteristic('Active').value,
    shown: () => service.getCharacteristic('CurrentHeaterCoolerState').value,
  }
}

const firstPoll = () => vi.advanceTimersByTimeAsync(3000)
const firstCheck = () => vi.advanceTimersByTimeAsync(6000)
const nextCheck = () => vi.advanceTimersByTimeAsync(120000)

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

describe.each(KINDS)('a plug shown as a $name, after a restart', (kind) => {
  it('is turned off with its tile before the temperature changes', async () => {
    const { sent, tapActive } = restore(kind, { currentState: kind.runningState, temp: kind.needsIt })
    await firstPoll()
    await tapActive(0)

    expect(sent).toEqual([0])
  })

  it('is turned off with its tile when the saved state was wrong', async () => {
    const { sent, tapActive } = restore(kind, { currentState: 1, temp: kind.needsIt })
    await firstPoll()
    await tapActive(0)

    expect(sent).toEqual([0])
  })

  it('is turned off when the room no longer needs it', async () => {
    const { sent, shown } = restore(kind, { currentState: kind.runningState, temp: kind.hadEnough })
    await firstCheck()
    expect(sent).toEqual([0])
    expect(shown()).toBe(1)

    // Told once, and not again on every check
    await nextCheck()
    expect(sent).toEqual([0])
  })

  it('is turned on when the room needs it, and shown as running', async () => {
    const { sent, shown } = restore(kind, { currentState: kind.runningState, temp: kind.needsIt })
    await firstCheck()
    await nextCheck()

    expect(sent).toEqual([1])
    expect(shown()).toBe(kind.runningState)
  })

  it('is left alone while its tile is off', async () => {
    const { sent } = restore(kind, { active: 0, temp: kind.needsIt })
    await firstCheck()
    await nextCheck()

    expect(sent).toEqual([])
  })
})

describe.each(KINDS)('a plug shown as a $name, while running', (kind) => {
  it('is turned off when a poll says it is on and the room does not need it', async () => {
    const { plug, sent } = restore(kind, { temp: kind.hadEnough })
    await firstCheck()
    sent.length = 0

    plug.onoff = 1
    await vi.advanceTimersByTimeAsync(10000)
    plug.onoff = 0
    await nextCheck()

    expect(sent).toEqual([0])
  })

  it('is not turned on again when somebody turned the plug off by hand', async () => {
    const { plug, room, sent } = restore(kind, { temp: kind.needsIt })
    await firstCheck()
    sent.length = 0

    plug.onoff = 0
    room.temp += 0.1
    await nextCheck()

    expect(sent).toEqual([])
  })

  it('tries again when turning it off failed, without waiting for a new temperature', async () => {
    const { plug, room, sent } = restore(kind, { temp: kind.needsIt })
    await firstCheck()
    sent.length = 0

    room.temp = kind.hadEnough
    plug.failing = true
    await nextCheck()
    plug.failing = false
    await nextCheck()
    await nextCheck()

    expect(sent).toEqual([0, 0])
  })

  it('uses the right command when the plug did not answer the first poll', async () => {
    const { plug, sent, tapActive } = restore(kind, { active: 0, temp: kind.needsIt })
    plug.offline = true
    await firstPoll()
    plug.offline = false
    await vi.advanceTimersByTimeAsync(10000)
    await tapActive(0)

    expect(sent).toEqual([0])
  })
})

describe.each(KINDS)('a plug shown as a $name, turned on by hand', (kind) => {
  it('is shown as on, and turned off once the room does not need it', async () => {
    const { active, plug, room, sent, shown } = restore(kind, { active: 0, temp: kind.needsIt })
    plug.onoff = 1
    await firstCheck()
    expect(active()).toBe(1)
    expect(shown()).toBe(kind.runningState)

    sent.length = 0
    room.temp = kind.hadEnough
    await nextCheck()
    expect(sent[0]).toBe(0)
  })

  it('is shown as off again when it is turned off by hand, and stays off', async () => {
    const { active, device, sent, shown } = restore(kind, { active: 0, temp: kind.needsIt })
    await firstCheck()

    device.applyPlugState({ onoff: 1 })
    device.applyPlugState({ onoff: 0 })
    expect(active()).toBe(0)
    expect(shown()).toBe(0)

    await nextCheck()
    expect(sent).toEqual([])
  })

  it('does not believe an old "on" just after the tile was turned off, but does later', async () => {
    const { active, device, tapActive } = restore(kind, { currentState: kind.runningState, temp: kind.needsIt })
    await firstCheck()
    const tapped = tapActive(0)
    await vi.advanceTimersByTimeAsync(1000)
    await tapped
    device.applyPlugState({ onoff: 1 })
    expect(device.cacheState).toBe(false)

    // The "off" was lost on the way, and the plug is still on
    await vi.advanceTimersByTimeAsync(10000)
    device.applyPlugState({ onoff: 1 })
    expect(device.cacheState).toBe(true)
    expect(active()).toBe(1)
  })
})
