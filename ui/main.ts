import type { ConfigEntry, Device } from '@bwp91/plugin-ui-kit'

import { definePluginUi, deviceFields, devicesTab, looseId, request, settingsTab, supportTab } from '@bwp91/plugin-ui-kit'

import logo from '../branding/Homebridge_x_Meross.png'
import Intro from './Intro.vue'

/** The sensors of a hub that the user hides. They are in the entry of the hub, as one text with commas. */
function hiddenSensors(entry: ConfigEntry): string[] {
  return String(entry.ignoreSubdevices ?? '').split(',').map(id => id.trim()).filter(Boolean)
}

function capitalise(text: unknown): string {
  return String(text ?? '').replace(/^./, first => first.toUpperCase())
}

export default definePluginUi({
  name: 'homebridge-meross',
  logo: { src: logo, width: '60%' },
  firstConfig: { name: 'Meross' },
  intro: Intro,
  tabs: [
    settingsTab(),
    devicesTab({
      fields: deviceFields({
        online: device => device.context.isOnline,
        id: device => device.context.subSerialNumber || device.context.serialNumber,
        // The name that it has in the settings
        idLabel: 'Device UUID',
        model: device => device.context.model,
        firmware: device => device.context.firmware,
        hardware: device => device.context.hardware,
        ipAddress: device => device.context.ipAddress,
        macAddress: device => device.context.macAddress,
        more: [
          {
            label: 'Connection Type',
            value: device => capitalise(device.context.connection),
          },
        ],
      }),
      config: {
        lists: [
          'singleDevices',
          'multiDevices',
          'lightDevices',
          'fanDevices',
          'diffuserDevices',
          'purifierDevices',
          'humidifierDevices',
          'thermostatDevices',
          'garageDevices',
          'rollerDevices',
          'babyDevices',
          'sensorDevices',
        ],
        idKey: 'serialNumber',
        idOf: device => device.context.serialNumber,
        newEntry: ({ context, displayName }: Device) => ({
          // The entry of a sensor is the one of its hub, so it gets the name of the hub
          name: context.subSerialNumber
            ? `${context.model} hub`
            : displayName,
          serialNumber: looseId(context.serialNumber),
        }),
        // The server knows the models of the plugin. A model that is in none of its lists cannot be added
        listFor: device => request('/getDeviceConfigKey', { model: device.context.model }),
        hideKey: 'ignoreDevice',
        // The sensors of a hub share the entry of the hub, so ignoreDevice would hide the hub and all its sensors (#816)
        isHidden: (entry, { context }) => context.subSerialNumber
          ? hiddenSensors(entry).includes(context.subSerialNumber)
          : !!entry.ignoreDevice,
        setHidden: (entry, { context }, hidden) => {
          if (context.subSerialNumber) {
            const others = hiddenSensors(entry).filter(id => id !== context.subSerialNumber)
            const all = hidden
              ? [...others, context.subSerialNumber]
              : others
            if (all.length) {
              entry.ignoreSubdevices = all.join(',')
            } else {
              delete entry.ignoreSubdevices
            }
          } else if (hidden) {
            entry.ignoreDevice = true
          } else {
            delete entry.ignoreDevice
          }
        },
      },
    }),
    supportTab(),
  ],
})
