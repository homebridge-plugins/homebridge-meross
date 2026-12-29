import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import deviceTypes from '../lib/device/index.js'
import { makeAccessory, makePlatform } from './harness.js'

/**
 * A door is shown as opening or closing as soon as it is asked for. When the
 * opener could not be reached, HomeKit went on showing that for a door that never
 * moved, until somebody moved it.
 */

const OPEN = 0
const CLOSED = 1
const OPENING = 2
const CLOSING = 3

function doorWith(handler) {
  const connection = { failing: false }
  const platform = makePlatform({
    sendUpdate: async () => {
      if (connection.failing) {
        throw new Error('device offline')
      }
      return {}
    },
  })
  const accessory = makeAccessory('Garage', { channel: 1 })
  const opener = makeAccessory('Opener')
  opener.control = {
    requestUpdate: () => {},
  }
  const device = new deviceTypes[handler](platform, accessory, opener)
  const char = name => accessory.getService('GarageDoorOpener').getCharacteristic(name)

  return {
    connection,
    // Homebridge keeps the value that was asked for, and then runs the handler
    ask: async (target) => {
      char('TargetDoorState').updateValue(target)
      await Promise.all([
        char('TargetDoorState').setHandler(target),
        vi.advanceTimersByTimeAsync(4000),
      ])
    },
    reports: isOpen => device.applyUpdate({
      channel: 1,
      open: isOpen ? 1 : 0,
    }),
    shows: () => ({
      current: char('CurrentDoorState').value,
      target: char('TargetDoorState').value,
    }),
    stop: () => {
      device.stopExtremePolling()
      clearInterval(accessory.refreshInterval)
    },
  }
}

describe.each(['deviceGarageSingle', 'deviceGarageSub'])('a %s that cannot be reached', (handler) => {
  let door

  beforeEach(() => {
    vi.useFakeTimers()
    door = doorWith(handler)
  })

  afterEach(() => {
    door.stop()
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('still shows as open when closing it failed', async () => {
    door.reports(true)
    door.connection.failing = true
    await door.ask(CLOSED)

    expect(door.shows()).toEqual({ current: OPEN, target: OPEN })
  })

  it('still shows as closed when opening it failed', async () => {
    door.reports(false)
    door.connection.failing = true
    await door.ask(OPEN)

    expect(door.shows()).toEqual({ current: CLOSED, target: CLOSED })
  })

  it('still shows as closing when opening it again on the way down failed', async () => {
    door.reports(true)
    await door.ask(CLOSED)
    expect(door.shows()).toEqual({ current: CLOSING, target: CLOSED })
    door.connection.failing = true
    await door.ask(OPEN)

    expect(door.shows()).toEqual({ current: CLOSING, target: CLOSED })
  })

  it('still shows a door that does move as moving', async () => {
    door.reports(true)
    await door.ask(CLOSED)
    expect(door.shows()).toEqual({ current: CLOSING, target: CLOSED })
    door.reports(false)
    expect(door.shows()).toEqual({ current: CLOSED, target: CLOSED })
    await door.ask(OPEN)
    expect(door.shows()).toEqual({ current: OPENING, target: OPEN })
  })
})
