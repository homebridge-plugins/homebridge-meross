import assert from 'node:assert/strict'

import { it } from 'vitest'

import MerossLightCct from '../lib/device/light-cct.js'
import MerossLightDimmer from '../lib/device/light-dimmer.js'
import MerossLightRgb from '../lib/device/light-rgb.js'
import { makeAccessory, makePlatform } from './harness.js'

function makeLight(Light) {
  const platform = makePlatform()
  const accessory = makeAccessory('Test Bulb', {
    options: { adaptiveLightingShift: -1 },
  })
  const light = new Light(platform, accessory)
  // Polling is not part of these tests, and no device is ever contacted
  clearInterval(accessory.refreshInterval)
  return { light, platform }
}

/**
 * Drags a slider the way the Home app does: a write every 50 ms, each one
 * starting before the last has finished, then waits for them all.
 */
async function drag(light, name, values) {
  const characteristic = light.service.getCharacteristic(name)
  const writes = []
  for (const value of values) {
    writes.push(characteristic.setHandler(value))
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  await Promise.all(writes)
}

function sent(platform, key) {
  return platform.sent
    .filter(({ toSend }) => toSend.namespace === 'Appliance.Control.Light')
    .map(({ toSend }) => toSend.payload.light[key])
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
  ['dimmer', MerossLightDimmer],
]) {
  it(`${label}: dragging the brightness slider sends only where it stops`, async () => {
    const { light, platform } = makeLight(Light)
    await drag(light, 'Brightness', [20, 35, 50, 65, 80])
    assert.deepEqual(sent(platform, 'luminance'), [80])
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
]) {
  it(`${label}: dragging the colour temperature slider sends only where it stops`, async () => {
    const { light, platform } = makeLight(Light)
    // A light that is off is not sent a colour temperature
    light.cacheState = true
    await drag(light, 'ColorTemperature', [200, 250, 300, 350])
    assert.equal(sent(platform, 'temperature').length, 1)
  })
}

it('rgb: a colour temperature sent while a brightness change waits carries the new brightness', async () => {
  const { light, platform } = makeLight(MerossLightRgb)
  light.cacheState = true
  light.cacheBright = 1
  const characteristic = light.service.getCharacteristic('Brightness')
  // Adaptive lighting's colour temperature for the previous brightness is
  // still waiting to be sent when HomeKit asks for 41%
  const temperature = light.service.getCharacteristic('ColorTemperature').setHandler(300)
  await new Promise(resolve => setTimeout(resolve, 50))
  await Promise.all([
    temperature,
    characteristic.setHandler(41),
  ])
  assert.deepEqual(sent(platform, 'luminance'), [41, 41])
})

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
  ['dimmer', MerossLightDimmer],
]) {
  it(`${label}: a report about an earlier brightness does not pull the slider back`, async () => {
    const { light } = makeLight(Light)
    light.cacheBright = 1
    await light.service.getCharacteristic('Brightness').setHandler(41)
    light.service.getCharacteristic('Brightness').value = 41
    light.applyUpdate({
      light: { luminance: 1, capacity: 4, channel: 0 },
    })
    assert.equal(light.service.getCharacteristic('Brightness').value, 41)
    assert.equal(light.cacheBright, 41)
  })

  it(`${label}: a brightness changed outside HomeKit is still shown`, async () => {
    const { light } = makeLight(Light)
    light.cacheBright = 20
    light.applyUpdate({
      light: { luminance: 60, capacity: 4, channel: 0 },
    })
    assert.equal(light.cacheBright, 60)
  })

  it(`${label}: sliding to 0 sends no brightness, which would turn the light back on`, async () => {
    const { light, platform } = makeLight(Light)
    light.cacheBright = 50
    await light.service.getCharacteristic('Brightness').setHandler(0)
    assert.deepEqual(sent(platform, 'luminance'), [])
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
  ['dimmer', MerossLightDimmer],
]) {
  it(`${label}: sliding up from off sets the brightness before switching on`, async () => {
    const { light, platform } = makeLight(Light)
    light.cacheState = false
    light.cacheBright = 50
    // HomeKit writes both at once
    await Promise.all([
      light.service.getCharacteristic('On').setHandler(true),
      light.service.getCharacteristic('Brightness').setHandler(20),
    ])
    const order = platform.sent.map(({ toSend }) => toSend.namespace)
    assert.deepEqual(order, ['Appliance.Control.Light', 'Appliance.Control.ToggleX'])
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
]) {
  it(`${label}: a report about an earlier colour temperature is not taken as a change outside HomeKit`, async () => {
    const { light } = makeLight(Light)
    light.cacheState = true
    await light.service.getCharacteristic('ColorTemperature').setHandler(500)
    // 439 mired, the light repeating a temperature from before the command
    light.applyUpdate({
      light: { temperature: 34, capacity: 2, channel: 0 },
    })
    assert.equal(light.cacheMired, 500)
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
  ['dimmer', MerossLightDimmer],
]) {
  it(`${label}: dragging down through 1% to 0 sends no brightness after the off command`, async () => {
    const { light, platform } = makeLight(Light)
    light.cacheState = true
    light.cacheBright = 10
    const down = light.service.getCharacteristic('Brightness').setHandler(1)
    await new Promise(resolve => setTimeout(resolve, 50))
    // HomeKit sends the 0 together with switching off
    await Promise.all([
      down,
      light.service.getCharacteristic('On').setHandler(false),
      light.service.getCharacteristic('Brightness').setHandler(0),
    ])
    const order = platform.sent.map(({ toSend }) => toSend.namespace)
    const off = order.indexOf('Appliance.Control.ToggleX')
    assert.notEqual(off, -1)
    assert.deepEqual(order.slice(off + 1), [])
    assert.deepEqual(sent(platform, 'luminance'), [])
  })

  it(`${label}: a change in the Meross app right after HomeKit's is shown once the light confirms HomeKit's`, async () => {
    const { light } = makeLight(Light)
    light.cacheBright = 20
    await light.service.getCharacteristic('Brightness').setHandler(50)
    light.applyUpdate({
      light: { luminance: 50, capacity: 4, channel: 0 },
    })
    light.applyUpdate({
      light: { luminance: 80, capacity: 4, channel: 0 },
    })
    assert.equal(light.cacheBright, 80)
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
]) {
  it(`${label}: a temperature change outside HomeKit is shown once the light confirms the one sent`, async () => {
    const { light } = makeLight(Light)
    light.cacheState = true
    await light.service.getCharacteristic('ColorTemperature').setHandler(500)
    light.applyUpdate({
      light: { temperature: 1, capacity: 2, channel: 0 },
    }) // about 500 mired
    light.applyUpdate({
      light: { temperature: 100, capacity: 2, channel: 0 },
    }) // much cooler
    assert.ok(light.cacheMired < 300)
  })

  it(`${label}: a temperature report that arrives while the send is in flight is not taken as a change outside HomeKit`, async () => {
    const { light, platform } = makeLight(Light)
    light.cacheState = true
    const send = platform.sendUpdate
    platform.sendUpdate = async (accessory, toSend) => {
      // The light repeats the temperature it had before this command
      light.applyUpdate({
        light: { temperature: 34, capacity: 2, channel: 0 },
      })
      return send(accessory, toSend)
    }
    let disabled = false
    light.alController = {
      isAdaptiveLightingActive: () => !disabled,
      disableAdaptiveLighting: () => (disabled = true),
    }
    await light.service.getCharacteristic('ColorTemperature').setHandler(500)
    assert.equal(disabled, false)
  })
}

for (const [label, Light] of [
  ['rgb', MerossLightRgb],
  ['cct', MerossLightCct],
]) {
  it(`${label}: a confirmation that arrives while the send is in flight keeps adaptive lighting on`, async () => {
    const { light, platform } = makeLight(Light)
    light.cacheState = true
    const send = platform.sendUpdate
    platform.sendUpdate = async (accessory, toSend) => {
      // The light confirms the new temperature before the send has finished
      light.applyUpdate({
        light: { temperature: toSend.payload.light.temperature, capacity: 2, channel: 0 },
      })
      return send(accessory, toSend)
    }
    let disabled = false
    light.alController = {
      isAdaptiveLightingActive: () => !disabled,
      disableAdaptiveLighting: () => (disabled = true),
    }
    await light.service.getCharacteristic('ColorTemperature').setHandler(450)
    assert.equal(disabled, false)
  })
}
