import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceHubValve from '../lib/device/hub-valve.js'
import { makeAccessory, makePlatform } from './harness.js'

/**
 * A radiator valve has one switch for each mode. When turning a mode off
 * failed, the plugin put back a switch that does not exist two seconds later,
 * and that stopped the whole of Homebridge.
 */

const MODES = [
  'ValveHeatMode',
  'ValveCoolMode',
  'ValveAutoMode',
  'ValveEconomyMode',
]

function valve() {
  const connection = { failing: false }
  const platform = makePlatform({
    sendUpdate: async () => {
      if (connection.failing) {
        throw new Error('device offline')
      }
      return {}
    },
  })
  const accessory = makeAccessory('Valve', { subSerialNumber: '0100' })
  const device = new deviceHubValve(platform, accessory, makeAccessory('Hub'))

  // Like Homebridge, which throws for a characteristic that is not a real one
  const { service } = device
  const update = service.updateCharacteristic.bind(service)
  service.updateCharacteristic = (name, value) => {
    if (!name) {
      throw new TypeError('Cannot read properties of undefined (reading \'updateValue\')')
    }
    return update(name, value)
  }

  return {
    connection,
    device,
    // Homebridge keeps the new value only when the handler did not fail
    tap: async (mode, value) => {
      const char = service.getCharacteristic(mode)
      await char.setHandler(value)
      char.updateValue(value)
    },
    modesOn: () => MODES.filter(mode => service.getCharacteristic(mode).value === true),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

/** Tap a switch while the valve cannot be reached, and wait for the tile to be put right */
async function failedTap({ connection, tap }, mode, value) {
  connection.failing = true
  const result = tap(mode, value).then(() => 'worked', () => 'failed')
  await vi.advanceTimersByTimeAsync(3000)
  expect(await result).toBe('failed')
}

describe('the mode switches of a radiator valve that cannot be reached', () => {
  it('shows the mode again when turning it off failed', async () => {
    const trv = valve()
    trv.device.applyUpdate({ mode: 3 })
    await failedTap(trv, 'ValveAutoMode', false)

    expect(trv.modesOn()).toEqual(['ValveAutoMode'])
  })

  it('shows a mode that was just turned on, before the valve reported it', async () => {
    const trv = valve()
    const turnedOn = trv.tap('ValveHeatMode', true)
    await vi.advanceTimersByTimeAsync(1000)
    await turnedOn
    await failedTap(trv, 'ValveHeatMode', false)

    expect(trv.modesOn()).toEqual(['ValveHeatMode'])
  })

  it('keeps the old mode when turning on another one failed', async () => {
    const trv = valve()
    trv.device.applyUpdate({ mode: 3 })
    await failedTap(trv, 'ValveHeatMode', true)

    expect(trv.modesOn()).toEqual(['ValveAutoMode'])
  })

  it('shows no mode when a new target temperature had put the valve in manual', async () => {
    const trv = valve()
    trv.device.applyUpdate({ mode: 3 })
    const targetSet = trv.device.internalTargetUpdate(21)
    await vi.advanceTimersByTimeAsync(1000)
    await targetSet
    await failedTap(trv, 'ValveHeatMode', true)

    expect(trv.modesOn()).toEqual([])
  })
})
