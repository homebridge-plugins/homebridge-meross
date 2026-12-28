import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAccessory } from './harness.js'

/**
 * People paste their log in public places when they ask for help. A user key in
 * it lets anybody who can reach the devices control them, so it is never there.
 */

vi.mock('axios', () => ({
  default: vi.fn(),
}))

// These build real HAP classes, which a plain object api cannot provide
vi.mock('../lib/utils/custom-chars.js', () => ({ default: class {} }))
vi.mock('../lib/utils/eve-chars.js', () => ({ default: class {} }))
vi.mock('../lib/fakegato/fakegato-history.js', () => ({
  default: () => class {},
}))

// Every device handler is replaced by one that only records it was built
vi.mock('../lib/device/index.js', () => {
  class FakeHandler {
    constructor(platform, accessory) {
      this.accessory = accessory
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

const KEY = 'fedcba9876543210fedcba9876543210'

function nameProxy() {
  return new Proxy({}, {
    get: (_target, prop) => (typeof prop === 'string'
      ? prop
      : undefined),
  })
}

function makeLog() {
  const log = vi.fn()
  log.warn = vi.fn()
  log.error = vi.fn()
  log.debug = vi.fn()
  return log
}

function makeApi(storagePath) {
  return {
    versionGreaterOrEqual: () => true,
    serverVersion: '2.0.0',
    on: vi.fn(),
    user: {
      storagePath: () => storagePath,
    },
    hap: {
      HAPLibraryVersion: () => '1.0.0',
      Service: nameProxy(),
      Characteristic: nameProxy(),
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
}

let storagePath
beforeEach(() => {
  storagePath = mkdtempSync(join(tmpdir(), 'meross-log-'))
  axios.mockReset()
})

afterEach(() => {
  rmSync(storagePath, { recursive: true, force: true })
})

/** Everything the plugin wrote to the log while it started */
async function startAndReadLog(config) {
  const log = makeLog()
  await new Platform(log, { platform: 'Meross', ...config }, makeApi(storagePath)).pluginSetup()
  return [log, log.warn, log.error, log.debug]
    .flatMap(fn => fn.mock.calls)
    .map(args => args.join(' '))
    .join('\n')
}

function localDevice(serialNumber, model) {
  return {
    serialNumber,
    model,
    name: `Device ${model}`,
    deviceUrl: '192.0.2.10',
    userkey: KEY,
  }
}

describe('a user key in the log', () => {
  it('is left out for a device that is not supported', async () => {
    const text = await startAndReadLog({
      userkey: KEY,
      singleDevices: [
        localDevice('2104000000000000000000000000abcd', 'XYZ999'),
      ],
    })

    // The rest of the details are still there for a new device request
    expect(text).toContain('"deviceType":"XYZ999"')
    expect(text).not.toContain(KEY)
  })

  it('is left out of the details of a supported device', async () => {
    const text = await startAndReadLog({
      userkey: KEY,
      singleDevices: [
        localDevice('2104000000000000000000000000abce', 'MSS110'),
      ],
    })

    expect(text).toContain('"deviceType":"MSS110"')
    expect(text).not.toContain(KEY)
  })

  it('is left out when a login is refused', async () => {
    axios.mockResolvedValue({
      data: {
        apiStatus: 1,
        info: 'Not today',
        data: { key: KEY },
      },
    })
    const text = await startAndReadLog({ username: 'someone@example.com', password: 'test-password' })

    expect(text).toContain('Not today')
    expect(text).not.toContain(KEY)
  })
})
