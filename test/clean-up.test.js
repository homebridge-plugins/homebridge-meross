import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAccessory, FakeCharacteristic } from './harness.js'

/**
 * The clean-up at the end of start-up removes accessories, and their rooms and
 * automations in HomeKit are lost with them. So it may only remove a device that is
 * really gone, or that the user has hidden, and never one that just cannot be used.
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
      built.push(`${accessory.UUID} ${accessory.context.connection}`)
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
const { defaultConfig } = (await import('../lib/utils/constants.js')).default

// The settings of a user are written into this one, so each test starts with a copy
const cleanConfig = { ...defaultConfig }

const LOGIN = { username: 'someone@example.com', password: 'test-password' }
const USER_KEY = '0123456789abcdef0123456789abcdef'
const PLUG = 'aaaa0000000000000000000000000001'
const OTHER_PLUG = 'bbbb0000000000000000000000000002'

let platform
let api
let log
let storagePath

beforeEach(() => {
  built.length = 0
  axios.mockReset()
  Object.assign(defaultConfig, cleanConfig)
  storagePath = mkdtempSync(join(tmpdir(), 'meross-clean-up-'))
})

afterEach(() => {
  platform.pluginShutdown()
  rmSync(storagePath, { recursive: true, force: true })
})

/** A device in the list that Meross sends */
function onAccount(uuid, more = {}) {
  return {
    uuid,
    deviceType: 'mss110',
    devName: 'Plug',
    channels: [{}],
    fmwareVersion: '1.0.0',
    ...more,
  }
}

/** Meross answers the login, and then sends this device list */
function merossSends(devices, subdevices = []) {
  axios.mockImplementation(async ({ url }) => {
    switch (url.split('/').pop()) {
      case 'signIn':
        return {
          data: {
            apiStatus: 0,
            data: { key: 'key', token: 'token', userid: '1' },
          },
        }
      case 'getSubDevices':
        return {
          data: { apiStatus: 0, info: 'Success', data: subdevices },
        }
      default:
        return {
          data: { apiStatus: 0, info: 'Success', data: devices },
        }
    }
  })
}

/** An accessory that Homebridge restores, from a time when its device worked */
function restored(serialNumber, connection, channel = '') {
  return {
    UUID: `uuid-${serialNumber}${channel}`,
    displayName: `Plug ${serialNumber}${channel}`,
    context: { connection, serialNumber },
    services: [
      {
        UUID: 'Switch',
        characteristics: [
          new FakeCharacteristic('On'),
        ],
      },
    ],
    getService: () => ({
      updateCharacteristic() {},
    }),
  }
}

async function start(config, cached) {
  log = vi.fn()
  log.warn = vi.fn()
  log.error = vi.fn()
  log.debug = vi.fn()
  api = {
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
  }
  platform = new Platform(log, { platform: 'Meross', ...config }, api)
  cached.forEach(accessory => platform.configureAccessory(accessory))
  await platform.pluginSetup()
  // A hub asks for its sensors after the set-up of the others is done
  await new Promise(resolve => setTimeout(resolve, 0))
}

const uuids = fn => fn.mock.calls.flatMap(([, , accessories]) => accessories.map(({ UUID }) => UUID))
const removed = () => uuids(api.unregisterPlatformAccessories)
const added = () => uuids(api.registerPlatformAccessories)
const warnings = () => log.warn.mock.calls.map(call => call.join(' ')).join('\n')
function saysNoResponse({ services: [{ characteristics: [on] }] }) {
  try {
    on.getHandler?.()
    return false
  } catch {
    return true
  }
}

function withAddress(serialNumber, more = {}) {
  return {
    serialNumber,
    name: 'Plug',
    model: 'MSS110',
    deviceUrl: '192.0.2.10',
    ...more,
  }
}

describe('the clean-up with "Force Local Control"', () => {
  const forced = { ...LOGIN, connection: 'local' }

  // `hybrid` is the first start with the setting on, and `local` each one after it
  it.each(['hybrid', 'local'])('keeps a %s device on the account that has no ip address yet', async (connection) => {
    merossSends([
      onAccount(PLUG),
      onAccount(OTHER_PLUG),
    ])
    const plug = restored(PLUG, connection)
    const other = restored(OTHER_PLUG, connection)
    await start({
      ...forced,
      singleDevices: [
        withAddress(OTHER_PLUG),
      ],
    }, [plug, other])

    expect(removed()).toEqual([])
    expect(saysNoResponse(plug)).toBe(true)
    expect(warnings()).toMatch(new RegExp(`${PLUG}.*IP address is not in the config`))

    // The one with an address works as before
    expect(saysNoResponse(other)).toBe(false)
    expect(built).toEqual([`uuid-${OTHER_PLUG} local`])
    expect(warnings()).not.toContain(OTHER_PLUG)
  })

  it('keeps each channel of a device with more than one', async () => {
    merossSends([
      onAccount(PLUG, {
        deviceType: 'mss620',
        channels: [{}, {}, {}],
      }),
    ])
    await start(forced, ['0', '1', '2'].map(channel => restored(PLUG, 'local', channel)))

    expect(removed()).toEqual([])
  })

  it('does not add a new accessory for a device that it cannot reach', async () => {
    merossSends([
      onAccount(PLUG),
    ])
    await start(forced, [])

    expect(added()).toEqual([])
    expect(warnings()).toContain(PLUG)
  })

  it.each([
    ['cloud', 'cloud'],
    ['default', 'hybrid'],
  ])('sets up a device with its own connection type (%s), without an ip address', async (own, used) => {
    merossSends([
      onAccount(PLUG),
    ])
    const plug = restored(PLUG, 'local')
    await start({
      ...forced,
      singleDevices: [
        { serialNumber: PLUG, name: 'Plug', connection: own },
      ],
    }, [plug])

    expect(removed()).toEqual([])
    expect(built).toEqual([`uuid-${PLUG} ${used}`])
    expect(saysNoResponse(plug)).toBe(false)
    expect(warnings()).not.toContain(PLUG)
  })

  it('removes a device that is gone from the account', async () => {
    merossSends([
      onAccount(OTHER_PLUG),
    ])
    await start(forced, [
      restored(PLUG, 'local'),
      restored(OTHER_PLUG, 'local'),
    ])

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })

  it('removes a device that the user has hidden', async () => {
    merossSends([
      onAccount(PLUG),
      onAccount(OTHER_PLUG),
    ])
    await start({
      ...forced,
      singleDevices: [
        { serialNumber: PLUG, name: 'Plug', ignoreDevice: true },
      ],
    }, [
      restored(PLUG, 'local'),
      restored(OTHER_PLUG, 'local'),
    ])

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })

  it('removes nothing when the login is refused, as the account is then not known', async () => {
    axios.mockResolvedValue({
      data: { apiStatus: 1008, info: 'Not registered', data: {} },
    })
    await start({ ...forced, userkey: USER_KEY }, [
      restored(PLUG, 'local'),
      restored(OTHER_PLUG, 'hybrid'),
    ])

    expect(removed()).toEqual([])
  })
})

describe('the clean-up without "Force Local Control"', () => {
  it.each(['cloud', 'hybrid'])('removes a %s device that is gone from the account, and no other', async (connection) => {
    merossSends([
      onAccount(OTHER_PLUG),
    ])
    await start(LOGIN, [
      restored(PLUG, connection),
      restored(OTHER_PLUG, connection),
    ])

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })

  it('removes a device that is gone from the config, when there is only a user key', async () => {
    await start({
      userkey: USER_KEY,
      singleDevices: [
        withAddress(OTHER_PLUG),
      ],
    }, [
      restored(PLUG, 'local'),
      restored(OTHER_PLUG, 'local'),
    ])

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })
})

describe('a hidden device that has an ip address in the config', () => {
  const config = {
    singleDevices: [
      withAddress(PLUG, { ignoreDevice: true }),
      withAddress(OTHER_PLUG),
    ],
  }
  const cached = () => [
    restored(PLUG, 'local'),
    restored(OTHER_PLUG, 'local'),
  ]

  it('is removed, and the others stay', async () => {
    merossSends([
      onAccount(PLUG),
      onAccount(OTHER_PLUG),
    ])
    await start({
      ...LOGIN,
      ...config,
    }, cached())

    expect(removed()).toEqual([`uuid-${PLUG}`])
    expect(built).toEqual([`uuid-${OTHER_PLUG} local`])
  })

  it('is removed and not set up when there is only a user key', async () => {
    await start({ userkey: USER_KEY, ...config }, cached())

    expect(removed()).toEqual([`uuid-${PLUG}`])
    expect(built).toEqual([`uuid-${OTHER_PLUG} local`])
  })
})

describe('a hub with "Force Local Control"', () => {
  const HUB = 'cccc0000000000000000000000000003'
  const forced = { ...LOGIN, connection: 'local' }

  beforeEach(() => {
    merossSends([
      onAccount(HUB, { deviceType: 'msh300', devName: 'Hub' }),
    ], [
      { subDeviceId: '0301', subDeviceName: 'Smoke', subDeviceType: 'gs559a' },
      { subDeviceId: '0302', subDeviceName: 'Leak', subDeviceType: 'ms400' },
    ])
  })

  // The sensors on it have the connection that the hub had at the last start
  it.each(['cloud', 'local'])('still uses the cloud, and keeps its %s sensors', async (connection) => {
    const smoke = restored(HUB, connection, '0301')
    const leak = restored(HUB, connection, '0302')
    await start(forced, [smoke, leak])

    expect(removed()).toEqual([])
    expect(built).toEqual([`uuid-${HUB} cloud`, `uuid-${HUB}0301 cloud`, `uuid-${HUB}0302 cloud`])
    expect(saysNoResponse(smoke)).toBe(false)
    expect(saysNoResponse(leak)).toBe(false)
  })

  it('still uses the cloud when it has an ip address in the config', async () => {
    await start({
      ...LOGIN,
      sensorDevices: [
        withAddress(HUB, { model: 'MSH300' }),
      ],
    }, [])

    expect(built).toContain(`uuid-${HUB} cloud`)
  })

  it('removes a sensor that the user has hidden, and no other', async () => {
    await start({
      ...forced,
      sensorDevices: [
        { serialNumber: HUB, name: 'Hub', ignoreSubdevices: '0302' },
      ],
    }, [
      restored(HUB, 'local', '0301'),
      restored(HUB, 'local', '0302'),
    ])

    expect(removed()).toEqual([`uuid-${HUB}0302`])
    expect(built).toEqual([`uuid-${HUB} cloud`, `uuid-${HUB}0301 cloud`])
  })
})

describe('the clean-up when Meross sends an empty device list', () => {
  const cached = () => [
    restored(PLUG, 'hybrid'),
    restored(OTHER_PLUG, 'local'),
  ]

  it('removes nothing, and says why', async () => {
    merossSends([])
    await start(LOGIN, cached())

    expect(removed()).toEqual([])
    expect(warnings()).toContain('no devices on the account')
  })

  it('logs in again when the empty list comes with an expired login', async () => {
    let logins = 0
    axios.mockImplementation(async ({ url }) => {
      if (url.endsWith('signIn')) {
        logins += 1
        return {
          data: {
            apiStatus: 0,
            data: { key: 'key', token: 'token', userid: '1' },
          },
        }
      }
      // The first login is no longer good by the time the list is asked for
      return {
        data: logins === 1
          ? { apiStatus: 1022, info: 'Token error', data: [] }
          : {
              apiStatus: 0,
              data: [
                onAccount(PLUG),
                onAccount(OTHER_PLUG),
              ],
            },
      }
    })
    await start(LOGIN, cached())

    expect(logins).toBe(2)
    expect(removed()).toEqual([])
    expect(built).toHaveLength(2)
  })

  it('says nothing when there are no accessories either', async () => {
    merossSends([])
    await start(LOGIN, [])

    expect(warnings()).not.toContain('no devices on the account')
  })

  it('still removes a device that the user has hidden', async () => {
    merossSends([])
    await start({
      ...LOGIN,
      singleDevices: [
        { serialNumber: PLUG, name: 'Plug', ignoreDevice: true },
      ],
    }, cached())

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })

  it('is not the same as a list with only devices that the user leaves out', async () => {
    merossSends([
      onAccount(PLUG, { deviceType: 'mss115', hdwareVersion: '9.0.0' }),
    ])
    await start({ ...LOGIN, ignoreMatter: true }, [
      restored(PLUG, 'hybrid'),
    ])

    expect(removed()).toEqual([`uuid-${PLUG}`])
  })
})
