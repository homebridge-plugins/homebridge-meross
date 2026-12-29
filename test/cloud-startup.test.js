import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import storage from 'node-persist'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAccessory, FakeCharacteristic } from './harness.js'

/**
 * When Meross had a server problem while Homebridge started, the saved login
 * was deleted and the plugin turned itself off until a restart. Accessories
 * kept their old values, and an account with a login code needed a new one.
 */

vi.mock('axios', () => ({
  default: vi.fn(),
}))
vi.mock('../lib/utils/custom-chars.js', () => ({ default: class {} }))
vi.mock('../lib/utils/eve-chars.js', () => ({ currentConsumptionUUID: 'consumption', default: class {} }))
vi.mock('../lib/fakegato/fakegato-history.js', () => ({
  default: () => class {},
}))

// Every device handler is replaced by one that only records it was built
const built = vi.hoisted(() => [])
vi.mock('../lib/device/index.js', () => {
  class FakeHandler {
    constructor(platform, accessory) {
      built.push(`${accessory.context.serialNumber} ${accessory.context.connection}`)
    }
  }
  return {
    default: new Proxy({}, {
      get: () => FakeHandler,
    }),
  }
})

const axios = (await import('axios')).default
const Platform = (await import('../lib/platform.js')).default

const USERNAME = 'someone@example.com'
const SAVED_LOGIN = `${USERNAME}:::saved-key:::saved-token:::1:::iotx.meross.com`
const CLOUD_PLUG = 'cloud0000000000000000000000000001'
const LOCAL_PLUG = 'local0000000000000000000000000001'

function cloudDevice(uuid) {
  return {
    uuid,
    deviceType: 'mss110',
    devName: 'Plug',
    channels: [{}],
    fmwareVersion: '1.0.0',
  }
}

function serverError(status) {
  return Object.assign(new Error('Request failed'), {
    code: 'ERR_BAD_RESPONSE',
    isAxiosError: true,
    response: { status },
  })
}

let storagePath
let platform
beforeEach(async () => {
  built.length = 0
  axios.mockReset()
  storagePath = mkdtempSync(join(tmpdir(), 'meross-startup-'))
  const saved = storage.create({
    dir: join(storagePath, 'bwp91_cache'),
  })
  await saved.init()
  await saved.setItem('Meross_All_Devices_temp', SAVED_LOGIN)
  // The files are written in real time, so only the waits are faked
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout'],
  })
})

afterEach(() => {
  platform.pluginShutdown()
  vi.useRealTimers()
  rmSync(storagePath, { recursive: true, force: true })
})

function start(config = {}, { cached = [] } = {}) {
  const log = vi.fn()
  log.warn = vi.fn()
  log.error = vi.fn()
  log.debug = vi.fn()
  platform = new Platform(log, {
    platform: 'Meross',
    username: USERNAME,
    password: 'test-password',
    ...config,
  }, {
    versionGreaterOrEqual: () => true,
    serverVersion: '2.0.0',
    on: vi.fn(),
    user: {
      storagePath: () => storagePath,
    },
    hap: {
      HAPStatus: { SUCCESS: 0, SERVICE_COMMUNICATION_FAILURE: -70402 },
      HapStatusError: class extends Error {},
      HAPLibraryVersion: () => '1.0.0',
      Service: {
        AccessoryInformation: { UUID: 'info' },
      },
      Characteristic: {
        ConfiguredName: { UUID: 'ConfiguredName' },
        Name: { UUID: 'Name' },
      },
      uuid: {
        generate: input => `uuid-${input}`,
      },
    },
    platformAccessory: class extends FakeAccessory {
      constructor(...args) {
        super(...args)
        this.services = []
        this.getService = () => ({
          setCharacteristic() {
            return this
          },
          updateCharacteristic() {},
        })
      }
    },
    registerPlatformAccessories: vi.fn(),
    unregisterPlatformAccessories: vi.fn(),
    updatePlatformAccessories: vi.fn(),
  })
  cached.forEach(accessory => platform.configureAccessory(accessory))
  return platform.pluginSetup()
}

const savedLogin = () => platform.storageData.getItem('Meross_All_Devices_temp')
const requests = () => axios.mock.calls.map(([{ url }]) => url.split('/').pop())

describe('a Meross server problem while Homebridge starts', () => {
  it('is waited out, and the saved login is kept and used', async () => {
    axios.mockRejectedValueOnce(serverError(503))
    axios.mockRejectedValueOnce(serverError(500))
    axios.mockResolvedValue({
      data: {
        apiStatus: 0,
        data: [
          cloudDevice(CLOUD_PLUG),
        ],
      },
    })

    const started = start({ mfaCode: '123456' })
    await vi.waitFor(() => expect(axios).toHaveBeenCalledTimes(1))
    expect(await savedLogin()).toBe(SAVED_LOGIN)
    await vi.advanceTimersByTimeAsync(30000)
    await vi.advanceTimersByTimeAsync(60000)
    await started

    // The account was never logged in to again, which needs a new code
    expect(requests()).toEqual(['devList', 'devList', 'devList'])
    expect(built).toEqual([`${CLOUD_PLUG} hybrid`])
    expect(await savedLogin()).toBe(SAVED_LOGIN)
  })

  it('refuses commands to a restored accessory, until its device is set up', async () => {
    const on = new FakeCharacteristic('On')
    const name = new FakeCharacteristic('Name')
    const accessory = {
      UUID: `uuid-${CLOUD_PLUG}`,
      displayName: 'Garage',
      context: { connection: 'hybrid', serialNumber: CLOUD_PLUG },
      services: [
        {
          UUID: 'Switch',
          characteristics: [on],
        },
        {
          UUID: 'info',
          characteristics: [name],
        },
      ],
      getService: () => ({
        updateCharacteristic() {},
      }),
    }
    axios.mockRejectedValueOnce(serverError(503))
    axios.mockResolvedValue({
      data: {
        apiStatus: 0,
        data: [
          cloudDevice(CLOUD_PLUG),
        ],
      },
    })

    const started = start({}, {
      cached: [accessory],
    })
    await vi.waitFor(() => expect(axios).toHaveBeenCalledTimes(1))
    expect(() => on.getHandler()).toThrow()
    expect(() => on.setHandler(false)).toThrow()
    expect(name.getHandler).toBeUndefined()

    await vi.advanceTimersByTimeAsync(30000)
    await started
    expect(built).toEqual([`${CLOUD_PLUG} hybrid`])
    expect(on).toMatchObject({ getHandler: undefined, setHandler: undefined, statusCode: 0 })
  })

  it('does not lose the saved login when a new login fails as well', async () => {
    axios.mockResolvedValue({
      data: { apiStatus: 5000, info: 'Unknown or generic error', data: {} },
    })
    await start()

    expect(requests()).toEqual(['devList', 'signIn'])
    expect(await savedLogin()).toBe(SAVED_LOGIN)
  })

  it('does not hold up local devices, and adds the others once Meross is back', async () => {
    axios.mockRejectedValueOnce(serverError(503))
    axios.mockResolvedValue({
      data: {
        apiStatus: 0,
        data: [
          cloudDevice(CLOUD_PLUG),
          cloudDevice(LOCAL_PLUG),
        ],
      },
    })
    await start({
      userkey: '0123456789abcdef0123456789abcdef',
      singleDevices: [
        {
          serialNumber: LOCAL_PLUG,
          name: 'Lamp',
          model: 'MSS110',
          deviceUrl: '192.0.2.10',
        },
      ],
    })
    expect(built).toEqual([`${LOCAL_PLUG} local`])

    await vi.advanceTimersByTimeAsync(30000)
    await vi.waitFor(() => expect(built).toHaveLength(2))

    // The local device is not set up a second time
    expect(built).toEqual([`${LOCAL_PLUG} local`, `${CLOUD_PLUG} hybrid`])
    expect(platform.accountDetails.key).toBe('saved-key')
  })

  it('sets up a hub from the config once Meross is back, as it only works through the cloud', async () => {
    axios.mockRejectedValueOnce(serverError(503))
    axios.mockResolvedValue({
      data: {
        apiStatus: 0,
        data: [
          {
            ...cloudDevice(LOCAL_PLUG),
            deviceType: 'msh300',
          },
        ],
      },
    })
    await start({
      userkey: '0123456789abcdef0123456789abcdef',
      sensorDevices: [
        {
          serialNumber: LOCAL_PLUG,
          name: 'Hub',
          model: 'MSH300',
          deviceUrl: '192.0.2.10',
        },
      ],
    })
    expect(built).toEqual([])

    await vi.advanceTimersByTimeAsync(30000)
    await vi.waitFor(() => expect(built).toEqual([`${LOCAL_PLUG} cloud`]))
  })
})
