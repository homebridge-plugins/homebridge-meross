import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceTypes from '../lib/device/index.js'
import { getDeviceConfigKey } from '../lib/homebridge-ui/config-key.js'
import platformConsts from '../lib/utils/constants.js'
import { makeAccessory, makePlatform } from './harness.js'

/**
 * The EM16P energy monitor measures power on each of its channels and has
 * nothing to switch. Each channel is shown as an outlet tile that is on while
 * the channel uses power, with the readings for the Eve app (#841).
 */

const SERIAL = '000000000000000000000000abcdef01'

// A reading as the device gives it: mW, mV, mA and Wh
function reading(channel, power, extra = {}) {
  return {
    channel,
    power,
    voltage: 120500,
    current: 4210,
    factor: 0.98,
    mConsume: 12345,
    ...extra,
  }
}

function monitor({ readings = [], context = {}, platform: overrides = {} } = {}) {
  const platform = makePlatform({
    sendUpdate: async (accessory, toSend) => {
      platform.sent.push(toSend)
      return toSend.namespace === 'Appliance.Control.ElectricityX'
        ? {
            data: {
              payload: { electricity: readings },
            },
          }
        : {
            data: { payload: {} },
          }
    },
    ...overrides,
  })
  const accessory = makeAccessory('Energy Monitor', { serialNumber: SERIAL, model: 'EM16P', ...context })
  const control = new deviceTypes.deviceEnergyMonitor(platform, accessory)
  return { accessory, control, platform }
}

function tile(accessory, channel) {
  return accessory.getServiceById('Outlet', `channel${channel}`)
}

function value(service, name) {
  return service.getCharacteristic(name).value
}

describe('the em16p energy monitor', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('is a supported model that the settings page files with the multi-channel devices', () => {
    expect(platformConsts.models.energyMonitor).toContain('EM16P')
    expect(getDeviceConfigKey('EM16P')).toBe('multiDevices')
    expect(platformConsts.allowed.multiDevices).toContain('inUsePowerThreshold')
  })

  it('asks the device for the readings of every channel at once', async () => {
    const { platform } = monitor()
    await vi.advanceTimersByTimeAsync(6000)

    const ask = platform.sent.find(sent => sent.namespace === 'Appliance.Control.ElectricityX')
    expect(ask).toEqual({
      method: 'GET',
      namespace: 'Appliance.Control.ElectricityX',
      payload: {
        electricity: { channel: 65535 },
      },
    })
  })

  it('shows each channel as an outlet tile with its readings in watts, volts, amps and kWh', async () => {
    const { accessory } = monitor({
      readings: [
        reading(1, 1500000),
        reading(2, 0),
      ],
    })
    await vi.advanceTimersByTimeAsync(6000)

    const one = tile(accessory, 1)
    expect(one.displayName).toBe('Channel 1')
    expect(value(one, 'ConfiguredName')).toBe('Channel 1')
    expect(value(one, 'CurrentConsumption')).toBe(1500)
    expect(value(one, 'Voltage')).toBe(120.5)
    expect(value(one, 'ElectricCurrent')).toBe(4.21)
    expect(value(one, 'TotalConsumption')).toBe(12.345)
    expect(tile(accessory, 2)).toBeDefined()
    expect(tile(accessory, 3)).toBeUndefined()
  })

  it('turns a tile on while its channel uses more than the in use threshold', async () => {
    const readings = [
      reading(1, 30000),
      reading(2, 5000),
    ]
    const { accessory, control } = monitor({
      readings,
      context: {
        options: { inUsePowerThreshold: 10 },
      },
    })
    await vi.advanceTimersByTimeAsync(6000)

    expect(value(tile(accessory, 1), 'On')).toBe(true)
    expect(value(tile(accessory, 1), 'OutletInUse')).toBe(true)
    expect(value(tile(accessory, 2), 'On')).toBe(false)

    // A pushed update turns it off again once the circuit stops
    control.receiveUpdate({
      header: { namespace: 'Appliance.Control.ElectricityX' },
      payload: {
        electricity: [
          reading(1, 2000),
        ],
      },
    })
    expect(value(tile(accessory, 1), 'On')).toBe(false)
    expect(value(tile(accessory, 1), 'OutletInUse')).toBe(false)
  })

  it('shows a channel feeding power back as zero and not in use', async () => {
    const { accessory } = monitor({
      readings: [
        reading(1, -800000, { mConsume: -500 }),
      ],
    })
    await vi.advanceTimersByTimeAsync(6000)

    expect(value(tile(accessory, 1), 'CurrentConsumption')).toBe(0)
    expect(value(tile(accessory, 1), 'TotalConsumption')).toBe(0)
    expect(value(tile(accessory, 1), 'On')).toBe(false)
  })

  it('puts a tapped tile back, as there is nothing to switch', async () => {
    const { accessory } = monitor({
      readings: [
        reading(1, 0),
      ],
    })
    await vi.advanceTimersByTimeAsync(6000)

    const on = tile(accessory, 1).getCharacteristic('On')
    on.value = true
    await on.setHandler(true)
    await vi.advanceTimersByTimeAsync(1000)

    expect(on.value).toBe(false)
    expect(accessory.log.messages().some(m => m.includes('nothing to switch'))).toBe(true)
  })

  it('leaves out the channels the user has hidden, and removes their old tiles', async () => {
    const accessory = makeAccessory('Energy Monitor', { serialNumber: SERIAL, model: 'EM16P' })
    accessory.addService('Outlet', 'Channel 2', 'channel2')
    const platform = makePlatform({
      hideChannels: [`${SERIAL}2`, `${SERIAL}3`],
      sendUpdate: async () => ({
        data: {
          payload: {
            electricity: [
              reading(1, 0),
              reading(2, 0),
              reading(3, 0),
            ],
          },
        },
      }),
    })
    void new deviceTypes.deviceEnergyMonitor(platform, accessory)
    await vi.advanceTimersByTimeAsync(6000)

    expect(tile(accessory, 1)).toBeDefined()
    expect(tile(accessory, 2)).toBeUndefined()
    expect(tile(accessory, 3)).toBeUndefined()
  })

  it('names a tile after the channel name from the meross app, but not the app placeholder', async () => {
    const { accessory } = monitor({
      readings: [
        reading(1, 0),
        reading(2, 0),
      ],
      context: {
        channelNames: [undefined, 'Dryer', 'em_channel_2'],
      },
    })
    await vi.advanceTimersByTimeAsync(6000)

    expect(tile(accessory, 1).displayName).toBe('Dryer')
    expect(tile(accessory, 2).displayName).toBe('Channel 2')
  })
})
