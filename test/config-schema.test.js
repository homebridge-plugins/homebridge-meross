import { readFileSync } from 'node:fs'

import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

const { schema } = JSON.parse(readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'))
const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema)

const device = {
  name: 'Lamp',
  serialNumber: '0'.repeat(32),
}

describe('the settings form', () => {
  it('lists its settings as the properties of an object', () => {
    expect(schema.type).toBe('object')
    expect(Object.keys(schema.properties)).toContain('name')
  })

  it('accepts an empty config and a config with a device', () => {
    expect(validate({})).toBe(true)
    expect(validate({
      name: 'Meross',
      lightDevices: [device],
    })).toBe(true)
  })

  const lists = Object.keys(schema.properties).filter(key => schema.properties[key].type === 'array')

  it.each(lists)('needs a name and a uuid for each device in %s', (list) => {
    expect(validate({
      [list]: [device],
    })).toBe(true)
    expect(validate({
      [list]: [
        { name: device.name },
      ],
    })).toBe(false)
    expect(validate({
      [list]: [
        { serialNumber: device.serialNumber },
      ],
    })).toBe(false)
  })
})
