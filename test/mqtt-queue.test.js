import { EventEmitter } from 'node:events'

import { connect } from 'mqtt'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MqttClient from '../lib/connection/mqtt.js'
import MerossPlatform from '../lib/platform.js'
import { makeAccessory } from './harness.js'

/**
 * A command given while the cloud connection was down was reported as failed
 * after nine seconds, but stayed in the queue. When the connection came back,
 * hours later maybe, it was still sent - and the garage door opened by itself.
 */

vi.mock('mqtt', () => ({
  connect: vi.fn(),
}))

const NAMESPACE = 'Appliance.GarageDoor.State'
function door(open) {
  return {
    method: 'SET',
    namespace: NAMESPACE,
    payload: {
      state: { open },
    },
  }
}

let accessory
let broker
let client
beforeEach(() => {
  vi.useFakeTimers()
  broker = Object.assign(new EventEmitter(), {
    end: () => {},
    publish: vi.fn(),
    subscribe: () => {},
  })
  connect.mockReturnValue(broker)
  accessory = makeAccessory('MSG100', { connection: 'cloud', serialNumber: 'uuid1' })
  client = new MqttClient({
    accountDetails: { key: 'test-key', userId: '1' },
  }, accessory)
  client.connect()
  accessory.mqtt = client
})

afterEach(() => {
  vi.useRealTimers()
})

const published = () => broker.publish.mock.calls.map(([, data]) => JSON.parse(data).payload.state.open)
const failure = promise => promise.catch(err => err)

describe('a cloud command given while the connection is down', () => {
  it('is never sent once it was reported as failed', async () => {
    const result = failure(client.sendUpdate(accessory, door(1)))
    await vi.advanceTimersByTimeAsync(9000)
    expect((await result).name).toBe('TimeoutError')

    broker.emit('connect')
    await vi.advanceTimersByTimeAsync(60000)

    expect(broker.publish).not.toHaveBeenCalled()
  })

  it('is sent when the connection is back in time', async () => {
    failure(client.sendUpdate(accessory, door(1)))
    await vi.advanceTimersByTimeAsync(5000)
    broker.emit('connect')
    await vi.advanceTimersByTimeAsync(0)

    expect(published()).toEqual([1])
  })

  it('is sent in the order the commands were given, so the last one decides', async () => {
    failure(client.sendUpdate(accessory, door(1)))
    failure(client.sendUpdate(accessory, door(0)))
    broker.emit('connect')
    await vi.advanceTimersByTimeAsync(0)

    expect(published()).toEqual([1, 0])
  })

  it('is not kept by the mqtt library either', () => {
    expect(connect.mock.lastCall[0].queueQoSZero).toBe(false)
  })

  it('is not sent after the queue of the device gave up, when the local try took time as well', async () => {
    const waits = []
    accessory.mqtt = {
      sendUpdate: async (_accessory, _toSend, maxWait) => waits.push(maxWait),
    }
    accessory.context.connection = 'hybrid'
    accessory.context.userkey = 'test-key'
    // The local try, which takes four seconds before it fails
    Object.defineProperty(accessory.context, 'deviceUrl', {
      get: () => {
        vi.setSystemTime(Date.now() + 4000)
        return undefined
      },
    })
    await MerossPlatform.prototype.sendUpdate.call({}, accessory, door(1))
    expect(waits).toEqual([5500])

    const result = failure(client.sendUpdate(accessory, door(1), waits[0]))
    await vi.advanceTimersByTimeAsync(5500)
    broker.emit('connect')
    await vi.advanceTimersByTimeAsync(0)

    expect((await result).name).toBe('TimeoutError')
    expect(broker.publish).not.toHaveBeenCalled()
  })
})
