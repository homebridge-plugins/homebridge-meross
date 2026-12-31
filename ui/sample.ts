import type { Sample } from '@bwp91/plugin-ui-kit/testing'

import { getDeviceConfigKey } from '../lib/homebridge-ui/config-key.js'

/** Made-up data for the tests and for `npm run ui:preview`. */
export default {
  config: {
    name: 'Meross',
    username: 'user@example.com',
    singleDevices: [
      { name: 'Kettle', serialNumber: 'AAAA-1111', showAs: 'default' },
    ],
  },
  accessories: [
    {
      UUID: '1',
      displayName: 'Kettle',
      context: {
        serialNumber: 'aaaa1111',
        model: 'MSS310',
        connection: 'hybrid',
        isOnline: true,
        ipAddress: '192.0.2.10',
        macAddress: 'AA:BB:CC:DD:EE:01',
        hardware: '2.0.0',
        firmware: '2.1.17',
      },
    },
    {
      UUID: '2',
      displayName: 'Hallway Sensor',
      context: {
        serialNumber: 'cccc3333',
        subSerialNumber: '1A00694ACBC7',
        model: 'MSH300',
        connection: 'cloud',
        isOnline: false,
      },
    },
    {
      UUID: '3',
      displayName: 'Loft Sensor',
      context: {
        serialNumber: 'cccc3333',
        subSerialNumber: '1A00694ACBC8',
        model: 'MSH300',
        connection: 'cloud',
        isOnline: true,
      },
    },
    {
      UUID: '4',
      displayName: 'New Thing',
      context: { serialNumber: 'dddd4444', model: 'XYZ1', connection: 'local' },
    },
  ],
  requests: {
    '/getDeviceConfigKey': ({ model }) => getDeviceConfigKey(model),
  },
} satisfies Sample
