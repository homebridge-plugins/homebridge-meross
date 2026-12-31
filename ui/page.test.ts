import { openPage } from '@bwp91/plugin-ui-kit/testing'
import { afterEach, describe, expect, it } from 'vitest'

import ui from './main.js'
import sample from './sample.js'

afterEach(() => {
  document.body.innerHTML = ''
})

function open(data = {}) {
  return openPage(ui, {
    ...sample,
    ...data,
  }, 'Meross')
}

describe('the settings page', () => {
  it('keeps all settings as they were when a user looks around and saves', async () => {
    const { click, host } = await open()
    for (const { label } of [...ui.tabs, ui.tabs[0]]) {
      await click(label)
    }
    expect(host.save()).toEqual([
      { platform: 'Meross', ...sample.config },
    ])
  })

  it('gives a new user the first settings', async () => {
    const { click, host } = await open({ config: undefined })
    await click('Continue →')
    expect(host.save()).toEqual([
      { platform: 'Meross', name: 'Meross' },
    ])
  })

  it('shows the details of a device, and the id of the sensor and not of its hub', async () => {
    const { choose, click, text } = await open()
    await click('My Devices')
    await choose('Device', 'Kettle')
    for (const row of [
      /Status\s*Online/,
      /Connection TypeHybrid/,
      /Device UUIDaaaa1111/,
      /ModelMSS310/,
      /IP Address192.0.2.10/,
      /MAC AddressAA:BB:CC:DD:EE:01/,
      /Hardware Version2.0.0/,
      /Firmware Version2.1.17/,
    ]) {
      expect(text()).toMatch(row)
    }
    await choose('Device', 'Hallway Sensor')
    expect(text()).toMatch(/Status\s*Offline/)
    expect(text()).toContain('Device UUID1A00694ACBC7')
  })
})

describe('the devices in the settings', () => {
  it('get one entry for a hub with two sensors, and none for a model that the plugin does not know', async () => {
    const { click, host } = await open()
    await click('My Devices')
    await click('Add all devices to the config')
    expect(host.toasts.at(-1)!.message).toBe('1 device(s) added, 2 already in the config, 1 unsupported - press Save to apply.')
    expect(host.save()).toEqual([
      {
        platform: 'Meross',
        ...sample.config,
        sensorDevices: [
          { name: 'MSH300 hub', serialNumber: 'cccc3333' },
        ],
      },
    ])
  })

  it('can hide one sensor of a hub, and leave the hub and the other sensor (#816)', async () => {
    const { choose, click, host } = await open()
    const entry = { name: 'MSH300 hub', serialNumber: 'cccc3333' }
    await click('My Devices')
    await choose('Device', 'Hallway Sensor')
    await click('Hide this device from Apple Home')
    expect(host.save()[0].sensorDevices).toEqual([
      { ...entry, ignoreSubdevices: '1A00694ACBC7' },
    ])

    await choose('Device', 'Loft Sensor')
    await click('Hide this device from Apple Home')
    expect(host.save()[0].sensorDevices).toEqual([
      { ...entry, ignoreSubdevices: '1A00694ACBC7,1A00694ACBC8' },
    ])

    await choose('Device', 'Hallway Sensor')
    await click('Show this device in Apple Home')
    await choose('Device', 'Loft Sensor')
    await click('Show this device in Apple Home')
    expect(host.save()[0].sensorDevices).toEqual([entry])
  })

  it('hide with ignoreDevice when it is not a sensor of a hub', async () => {
    const { choose, click, host } = await open()
    await click('My Devices')
    await choose('Device', 'Kettle')
    await click('Hide this device from Apple Home')
    expect(host.save()[0].singleDevices).toEqual([
      { ...sample.config.singleDevices[0], ignoreDevice: true },
    ])
  })

  it('are really gone after "Remove All Devices" and Save', async () => {
    const { click, host } = await open()
    await click('My Devices')
    await click('Remove all devices from the config')
    await click('Confirm: Remove all devices from the config')
    expect(host.save()).toEqual([
      { platform: 'Meross', name: 'Meross', username: 'user@example.com' },
    ])
  })
})
