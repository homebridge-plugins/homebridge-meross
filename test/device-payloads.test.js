import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceTypes from '../lib/device/index.js'
import { buildHandler } from './build-handlers.js'
import { payloads } from './payloads.js'

/**
 * What a handler does with a message a real device actually sent.
 *
 * The snapshot next door records what each handler builds. This records what it
 * then does with what arrives.
 */

describe('the presence sensor, on payloads from a real MS600', () => {
  const Handler = deviceTypes.deviceSensorPresence
  const name = 'deviceSensorPresence'

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const build = () => {
    const built = buildHandler(name, Handler)
    expect(built.error).toBeUndefined()
    return built
  }

  it('reads the light level in lux (#582)', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.ms600Lux.payload })

    expect(accessory.getService('LightSensor')
      .getCharacteristic('CurrentAmbientLightLevel').value).toBe(181)
    cleanup()
  })

  it('reads a light level of zero, which is what a dark room reports', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.ms600Lux.payload })
    device.receiveUpdate({ payload: payloads.ms600LuxDark.payload })

    // Zero is a real reading, not a missing one. Skipped as falsy, the sensor
    // would sit at its last daylight value for as long as the room stayed dark.
    expect(accessory.getService('LightSensor')
      .getCharacteristic('CurrentAmbientLightLevel').value).toBe(0)
    cleanup()
  })

  it('turns a presence value into occupancy, and absence back off (#582)', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.ms600Presence.payload })
    expect(accessory.getService('OccupancySensor')
      .getCharacteristic('OccupancyDetected').value).toBe(1)

    device.receiveUpdate({ payload: payloads.ms600Absence.payload })
    expect(accessory.getService('OccupancySensor')
      .getCharacteristic('OccupancyDetected').value).toBe(0)
    cleanup()
  })

  it('keeps the incoming message out of the warning log', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.ms600Presence.payload })

    // Every other handler logs this at debug. A presence sensor pushes one of
    // these every few seconds, and the full message carries the header's `sign`
    // - a value derived from the owner's device key - so at warn level it both
    // floods the log and puts that in it.
    expect(accessory.logWarn.calls).toHaveLength(0)
    cleanup()
  })

  it('keeps the answer to a poll out of the normal log', async () => {
    const answer = {
      header: { sign: 'signature' },
      payload: {
        all: {
          system: {
            firmware: { innerIp: '192.0.2.10', version: '1.0.0' },
            online: { status: 1 },
          },
        },
      },
    }
    const { device, accessory, cleanup } = buildHandler(name, Handler, {
      sendUpdate: async () => ({ data: answer }),
    })
    await device.requestUpdate()

    // It has the network details and signature of the device in it, and people
    // post their log when they ask for help
    expect(accessory.logDebug.messages().join()).toContain('signature')
    expect([
      ...accessory.logWarn.messages(),
      ...accessory.log.messages(),
    ].join()).not.toContain('signature')
    cleanup()
  })

  it('ignores a message with nothing in it, rather than throwing', () => {
    const { device, cleanup } = build()

    expect(() => device.receiveUpdate({})).not.toThrow()
    expect(() => device.receiveUpdate({ payload: {} })).not.toThrow()
    cleanup()
  })
})

/**
 * The MTS960 speaks a different thermostat message from the wall thermostats it
 * used to be grouped with - `modeB`, in hundredths of a degree, with 2 for off.
 * Read as one of those, nothing matched: the temperature sat at 0 and the heat
 * switch never moved (#809).
 */
describe('the mts960 plug-in thermostat, on payloads from a real device', () => {
  const Handler = deviceTypes.deviceThermostatMts960
  const name = 'deviceThermostatMts960'
  const thermostat = accessory => accessory.getService('Thermostat')
  const value = (accessory, char) => thermostat(accessory).getCharacteristic(char).value

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const build = () => {
    const built = buildHandler(name, Handler)
    expect(built.error).toBeUndefined()
    return built
  }

  it('reads the temperature, the setpoint and heating (#809)', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.mts960ScheduleHeating.payload })

    expect(value(accessory, 'CurrentTemperature')).toBe(17.23)
    expect(value(accessory, 'TargetTemperature')).toBe(18)
    expect(value(accessory, 'TargetHeatingCoolingState')).toBe(1)
    expect(value(accessory, 'CurrentHeatingCoolingState')).toBe(1)
    cleanup()
  })

  it('reads cooling with the relay idle, and keeps the setpoint a timer reports as 0', () => {
    const { device, accessory, cleanup } = build()

    device.receiveUpdate({ payload: payloads.mts960ScheduleHeating.payload })
    device.receiveUpdate({ payload: payloads.mts960TimerCoolingIdle.payload })

    expect(value(accessory, 'CurrentTemperature')).toBe(19.36)
    expect(value(accessory, 'TargetHeatingCoolingState')).toBe(2)
    expect(value(accessory, 'CurrentHeatingCoolingState')).toBe(0)
    expect(value(accessory, 'TargetTemperature')).toBe(18)
    cleanup()
  })

  it('sends off as 2, and a setpoint in hundredths of a degree', async () => {
    const { accessory, platform, cleanup } = build()

    const off = thermostat(accessory).getCharacteristic('TargetHeatingCoolingState').setHandler(1)
    await vi.advanceTimersByTimeAsync(1000)
    await off
    const target = thermostat(accessory).getCharacteristic('TargetTemperature').setHandler(21.5)
    await vi.advanceTimersByTimeAsync(1000)
    await target
    const turnOff = thermostat(accessory).getCharacteristic('TargetHeatingCoolingState').setHandler(0)
    await vi.advanceTimersByTimeAsync(1000)
    await turnOff

    // the startup status poll goes out in among these, so look at commands only
    const sent = platform.sent.map(s => s.toSend).filter(s => s.namespace !== 'Appliance.System.All')
    expect(sent.every(s => s.namespace === 'Appliance.Control.Thermostat.ModeB')).toBe(true)
    expect(sent.map(s => s.payload.modeB[0])).toEqual([
      {
        channel: 0,
        onoff: 1,
        mode: 1,
        working: 1,
      },
      {
        channel: 0,
        mode: 1,
        working: 1,
        targetTemp: 2150,
      },
      { channel: 0, onoff: 2 },
    ])
    cleanup()
  })
})

/**
 * On the MTS215 `onoff` is whether the thermostat is switched on and `state` is
 * the relay. With a boiler the relay opens once the target is reached and only
 * closes again after the device's hysteresis, and in between Home showed the
 * thermostat as off although it was still on and about to heat again (#824).
 */
describe('the mts215 thermostat, between heating cycles', () => {
  const Handler = deviceTypes.deviceThermostatMts215
  const name = 'deviceThermostatMts215'

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // The harness has no HAP enum values, so these read what the handler holds:
  // cacheState is the target (switched on or off), cacheWorking the relay
  it('stays on, and idle, while the relay is open between cycles', () => {
    const built = buildHandler(name, Handler)
    expect(built.error).toBeUndefined()
    const { device, cleanup } = built

    device.applyUpdate({
      mode: [
        { channel: 0, onoff: 1, state: 1 },
      ],
    })
    expect([device.cacheState, device.cacheWorking]).toEqual([1, 1])

    // The target is reached, so the relay opens, but the thermostat is still on
    device.applyUpdate({
      mode: [
        { channel: 0, onoff: 1, state: 0 },
      ],
    })
    expect([device.cacheState, device.cacheWorking]).toEqual([1, 0])
    cleanup()
  })

  it('shows off when the thermostat is switched off', () => {
    const { device, cleanup } = buildHandler(name, Handler)

    device.applyUpdate({
      mode: [
        { channel: 0, onoff: 1, state: 1 },
      ],
    })
    device.applyUpdate({
      mode: [
        { channel: 0, onoff: 0, state: 0 },
      ],
    })

    expect([device.cacheState, device.cacheWorking]).toEqual([0, 0])
    cleanup()
  })
})

/**
 * The MTS200 showed as off as soon as the room was warm enough, because `state`
 * was read as its switch. Turning it off then did nothing, as it seemed to be off
 * already, and the heating came back on once the room had cooled down.
 */
describe('the mts200 thermostat, on a payload from a real device', () => {
  const Handler = deviceTypes.deviceThermostat
  const name = 'deviceThermostat'
  const ON_IDLE = payloads.mts200OnIdle.payload

  let built
  let sent

  beforeEach(() => {
    vi.useFakeTimers()
    sent = []
    built = buildHandler(name, Handler, {
      sendUpdate: async (_accessory, toSend) => {
        sent.push(toSend.payload.mode[0])
        return {}
      },
    })
    expect(built.error).toBeUndefined()
  })

  afterEach(() => {
    built.cleanup()
    vi.useRealTimers()
  })

  const char = charName => built.accessory.getService('Thermostat').getCharacteristic(charName)
  const reports = change => built.device.applyUpdate({
    mode: [
      {
        ...ON_IDLE.mode[0],
        ...change,
      },
    ],
  })
  const set = async (charName, value) => {
    const done = char(charName).setHandler(value)
    await vi.advanceTimersByTimeAsync(500)
    await done
  }
  const shows = () => ({
    target: char('TargetHeatingCoolingState').value,
    current: char('CurrentHeatingCoolingState').value,
  })

  it('shows as on, and not heating, when the room is warm enough', () => {
    built.device.applyUpdate(ON_IDLE)
    expect(shows()).toEqual({ target: 1, current: 0 })
  })

  it('follows the device when it starts to heat, stops again, and is switched off', () => {
    reports({ state: 1, currentTemp: 225 })
    expect(shows()).toEqual({ target: 1, current: 1 })
    reports({ state: 0 })
    expect(shows()).toEqual({ target: 1, current: 0 })
    reports({ onoff: 0, state: 0 })
    expect(shows()).toEqual({ target: 0, current: 0 })
  })

  it('does not go on showing as heating after a restart', () => {
    reports({ state: 1 })
    const { accessory } = built
    const restarted = new Handler(built.platform, accessory)
    clearInterval(accessory.refreshInterval)

    // Nothing else changed, only the heating stopped while Homebridge was down
    restarted.applyUpdate({
      mode: [
        { ...ON_IDLE.mode[0], state: 0 },
      ],
    })
    expect(shows()).toEqual({ target: 1, current: 0 })
  })

  it('is turned off when the room is warm enough', async () => {
    built.device.applyUpdate(ON_IDLE)
    await set('TargetHeatingCoolingState', 0)
    expect(sent).toEqual([
      { channel: 0, onoff: 0 },
    ])
  })

  it('is told to turn off even when it seems to be off already, but not to turn on twice', async () => {
    reports({ onoff: 0 })
    await set('TargetHeatingCoolingState', 0)
    expect(sent).toEqual([
      { channel: 0, onoff: 0 },
    ])

    await set('TargetHeatingCoolingState', 1)
    await set('TargetHeatingCoolingState', 1)
    expect(sent).toEqual([
      { channel: 0, onoff: 0 },
      { channel: 0, onoff: 1 },
    ])
  })

  it('does not show as heating because of a new target, until the device says so', async () => {
    reports({ onoff: 0 })
    await set('TargetTemperature', 30)
    expect(shows()).toEqual({ target: 0, current: 0 })
  })

  it('stays on in homekit after a mode was picked', async () => {
    built.device.applyUpdate(ON_IDLE)
    await set('ValveEconomyMode', true)
    expect(built.device.cacheState).toBe(1)
  })
})
