import PQueue from 'p-queue'

import mqttClient from '../connection/mqtt.js'
import platformConsts from '../utils/constants.js'
import { hasProperty, isTimeoutError, parseError } from '../utils/functions.js'
import platformLang from '../utils/lang-en.js'
import { noteHubStatus, noteSensorHeard } from '../utils/sensor-reports.js'

/**
 * Find the nested object in a hub sub-device entry that carries its sensor
 * readings.
 *
 * Meross names that object after the model, `ms100` on an MS100, so keying on
 * one name means a new sensor that uses the same fields silently reports
 * nothing. Match on the fields instead. The MS130 is different again: it uses
 * `tempHumi` with other field names, and has its own branch below.
 *
 * @param {object} subdevice a `digest.hub.subdevice` entry
 * @returns {object|undefined} the readings object, if there is one
 */
export function readingsFrom(subdevice) {
  return Object.values(subdevice || {}).find(value => value
    && typeof value === 'object'
    && !Array.isArray(value)
    && (hasProperty(value, 'latestTemperature') || hasProperty(value, 'latestHumidity')))
}

/**
 * Turn an MS130's readings into the update the sensor handler takes.
 *
 * The MS130 reports temperature in hundredths of a degree and humidity in
 * tenths of a percent, where the MS100 uses tenths for both. The handler works
 * in tenths, so the temperature is brought down to match.
 *
 * @param {number|undefined} temp the temperature, in hundredths of a degree
 * @param {number|undefined} humi the humidity, in tenths of a percent
 * @returns {object} the update for the sensor handler
 */
export function ms130Update(temp, humi) {
  const update = {}
  if (typeof temp === 'number') {
    update.temperature = Math.round(temp / 10)
  }
  if (typeof humi === 'number') {
    update.humidity = humi
  }
  return update
}

export default class {
  constructor(platform, accessory) {
    // Set up variables from the platform
    this.devicesInHB = platform.devicesInHB
    this.hapChar = platform.api.hap.Characteristic
    this.hapErr = platform.api.hap.HapStatusError
    this.hapServ = platform.api.hap.Service
    this.platform = platform

    // Set up variables from the accessory
    this.accessory = accessory
    this.mtsList = []
    this.waterList = []
    this.name = accessory.displayName
    const cloudRefreshRate = hasProperty(platform.config, 'cloudRefreshRate')
      ? platform.config.cloudRefreshRate
      : platformConsts.defaultValues.cloudRefreshRate
    const localRefreshRate = hasProperty(platform.config, 'refreshRate')
      ? platform.config.refreshRate
      : platformConsts.defaultValues.refreshRate
    this.pollInterval = accessory.context.connection === 'local'
      ? localRefreshRate
      : cloudRefreshRate

    // Not sure how realtime mqtt updates work with this device, so force enable cloud polling
    if (this.pollInterval === 0) {
      this.pollInterval = 30000
    }

    // Create the queue used for sending device requests
    this.updateInProgress = false
    this.queue = new PQueue({
      concurrency: 1,
      interval: 250,
      intervalCap: 1,
      timeout: 10000,
      throwOnTimeout: true,
    })
    this.queue.addEventListener('idle', () => {
      this.updateInProgress = false
    })

    // Set up the mqtt client for cloud devices to send and receive device updates
    if (accessory.context.connection !== 'local') {
      this.accessory.mqtt = new mqttClient(platform, this.accessory)
      this.accessory.mqtt.connect()
    }

    // Always request a device update on startup, then start the interval for polling
    setTimeout(() => this.requestUpdate(true), 5000)
    this.accessory.refreshInterval = setInterval(
      () => this.requestUpdate(),
      this.pollInterval * 1000,
    )
  }

  async requestUpdate(firstRun = false) {
    try {
      // Don't continue if an update is currently being sent to the device
      if (this.updateInProgress) {
        return
      }

      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Send the request
        const res = await this.platform.sendUpdate(this.accessory, {
          namespace: 'Appliance.System.All',
          payload: {},
        })

        // Log the received data
        this.accessory.logDebug(`${platformLang.incPoll}: ${JSON.stringify(res.data)}`)

        // Check the response is in a useful format
        const data = res.data.payload
        if (data.all) {
          if (
            data.all.digest
            && data.all.digest.hub
            && data.all.digest.hub.subdevice
            && Array.isArray(data.all.digest.hub.subdevice)
          ) {
            // Rebuild these each poll. They used to be appended to and never
            // cleared, so with one valve on the hub and the default 300s refresh
            // the follow-up request carried 288 copies of the same id after a day,
            // growing until the hub stopped answering and state stopped updating.
            this.mtsList = []
            this.waterList = []

            data.all.digest.hub.subdevice.forEach((subdevice) => {
              noteHubStatus(this.platform.sensorReports, subdevice)

              // Check whether the homebridge accessory this relates to exists
              const subAcc = this.devicesInHB.get(
                this.platform.api.hap.uuid.generate(
                  this.accessory.context.serialNumber + subdevice.id,
                ),
              )

              // No need to continue if the accessory doesn't exist nor the receiver function
              if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
                return
              }

              // Properties we need are in ms100 object
              if (subdevice.ms100) {
                // Apply the update to the accessory
                const update = {}
                if (hasProperty(subdevice.ms100, 'latestTemperature')) {
                  update.temperature = subdevice.ms100.latestTemperature
                }
                if (hasProperty(subdevice.ms100, 'latestHumidity')) {
                  update.humidity = subdevice.ms100.latestHumidity
                }
                if (hasProperty(subdevice.ms100, 'voltage')) {
                  update.voltage = subdevice.ms100.voltage
                }
                subAcc.control.applyUpdate(update)
              } else if (subdevice.mst) {
                // MST100 sprinkler timer - extract onoff from digest
                const update = {}
                if (hasProperty(subdevice.mst, 'onoff')) {
                  update.onoff = subdevice.mst.onoff
                }
                if (hasProperty(subdevice.mst, 'voltage')) {
                  update.voltage = subdevice.mst.voltage
                }
                subAcc.control.applyUpdate(update)
              } else if (subdevice.waterLeak) {
                // Apply the update to the accessory
                subAcc.control.applyUpdate(subdevice)
              } else if (subdevice.smokeAlarm) {
                // Smoke alarms report a status code, which the handler reads
                subAcc.control.applyUpdate({ smoke: subdevice.smokeAlarm.status })
              } else if (subdevice.doorWindow) {
                // MS200 door and window sensor, where status 1 means open
                subAcc.control.applyUpdate({ contact: subdevice.doorWindow.status })
              } else if (subdevice.tempHumi) {
                // MS130, which names its readings `temp` and `humi`
                subAcc.control.applyUpdate(ms130Update(subdevice.tempHumi.temp, subdevice.tempHumi.humi))
              } else if (readingsFrom(subdevice)) {
                // Other sensors may wrap the same fields in an object named
                // after their model, so match on the fields rather than adding
                // a branch per model
                const readings = readingsFrom(subdevice)
                const update = {}
                if (hasProperty(readings, 'latestTemperature')) {
                  update.temperature = readings.latestTemperature
                }
                if (hasProperty(readings, 'latestHumidity')) {
                  update.humidity = readings.latestHumidity
                }
                if (hasProperty(readings, 'voltage')) {
                  update.voltage = readings.voltage
                }
                subAcc.control.applyUpdate(update)
              } else if (subdevice.status === 2 && subAcc.control.battService) {
                // If the status is 2 then has been reported offline - report a battery of 0
                subAcc.control.applyUpdate({ voltage: 0 })
              }

              // After the reading, which can be from before the sensor went offline
              this.noteOffline(subAcc, subdevice.status === 2)

              // Check to see if any MTS exist
              if (hasProperty(subdevice, 'scheduleBMode')) {
                this.mtsList.push(subdevice.id)
              }

              // Check to see if any MST (sprinkler) exist
              if (hasProperty(subdevice, 'mst')) {
                this.waterList.push(subdevice.id)
              }
            })
          }

          // A flag to check if we need to update the accessory context
          let needsUpdate = false

          // Get the mac address and hardware version of the device
          if (data.all.system) {
            // Mac address and hardware don't change regularly so only get on first poll
            if (firstRun && data.all.system.hardware) {
              this.accessory.context.macAddress = data.all.system.hardware.macAddress.toUpperCase()
              this.accessory.context.hardware = data.all.system.hardware.version
            }

            // Get the ip address and firmware of the device
            if (data.all.system.firmware) {
              // Check for an IP change each and every time the device is polled
              if (this.accessory.context.ipAddress !== data.all.system.firmware.innerIp) {
                this.accessory.context.ipAddress = data.all.system.firmware.innerIp
                needsUpdate = true
              }

              // Firmware doesn't change regularly so only get on first poll
              if (firstRun) {
                this.accessory.context.firmware = data.all.system.firmware.version
              }
            }
          }

          // Get the cloud online status of the device
          if (data.all.system.online) {
            const isOnline = data.all.system.online.status === 1
            if (this.accessory.context.isOnline !== isOnline) {
              this.accessory.context.isOnline = isOnline
              needsUpdate = true
            }
          }

          // Update the accessory cache if anything has changed
          if (needsUpdate || firstRun) {
            this.devicesInHB.forEach((subAcc) => {
              if (subAcc.context.serialNumber === this.accessory.context.serialNumber) {
                subAcc.context = {
                  ...subAcc.context,
                  macAddress: this.accessory.context.macAddress,
                  hardware: this.accessory.context.hardware,
                  ipAddress: this.accessory.context.ipAddress,
                  firmware: this.accessory.context.firmware,
                  isOnline: this.accessory.context.isOnline,
                }
                this.platform.updateAccessory(subAcc)
              }
            })
          }
        }

        // Request status for any MTS devices that exist
        if (this.mtsList.length > 0) {
          const payload = { all: [] }
          this.mtsList.forEach(id => payload.all.push({ id }))

          // Send the request
          const res2 = await this.platform.sendUpdate(this.accessory, {
            namespace: 'Appliance.Hub.Mts100.All',
            payload,
            method: 'GET',
          })

          // Log the received data
          this.accessory.logDebug(`${platformLang.incPoll}: ${JSON.stringify(res2.data)}`)

          const data2 = res2.data.payload
          if (data2.all && Array.isArray(data2.all)) {
            data2.all.forEach((entry) => {
              // Check whether the homebridge accessory this relates to exists
              const subAcc = this.devicesInHB.get(
                this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
              )

              // No need to continue if the accessory doesn't exist nor the receiver function
              if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
                return
              }

              const toReturn = {}
              if (entry.togglex && hasProperty(entry.togglex, 'onoff')) {
                toReturn.state = entry.togglex.onoff
              }
              if (entry.temperature) {
                if (hasProperty(entry.temperature, 'room')) {
                  toReturn.currTemperature = entry.temperature.room / 10
                }
                if (hasProperty(entry.temperature, 'currentSet')) {
                  toReturn.targTemperature = entry.temperature.currentSet / 10
                }
                if (hasProperty(entry.temperature, 'openWindow')) {
                  toReturn.openWindow = entry.temperature.openWindow
                }
              }
              if (entry.mode && hasProperty(entry.mode, 'state')) {
                toReturn.mode = entry.mode.state
              }

              // Apply the update
              if (Object.keys(toReturn).length > 0) {
                subAcc.control.applyUpdate(toReturn)
              }
            })
          }
        }

        // Request status for any MST (sprinkler) devices that exist
        if (this.waterList.length > 0) {
          const payload = {
            control: this.waterList.map(id => ({ subId: id, channel: 0 })),
          }

          // Send the request
          const res3 = await this.platform.sendUpdate(this.accessory, {
            namespace: 'Appliance.Control.Water',
            payload,
            method: 'GET',
          })

          // Log the received data
          this.accessory.logDebug(`${platformLang.incPoll}: ${JSON.stringify(res3.data)}`)

          const data3 = res3.data.payload
          if (data3.control && Array.isArray(data3.control)) {
            data3.control.forEach((entry) => {
              // Check whether the homebridge accessory this relates to exists
              const subAcc = this.devicesInHB.get(
                this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.subId),
              )

              // No need to continue if the accessory doesn't exist nor the receiver function
              if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
                return
              }

              const toReturn = {}
              if (hasProperty(entry, 'onoff')) {
                toReturn.onoff = entry.onoff
              }
              if (hasProperty(entry, 'dura')) {
                toReturn.dura = entry.dura
              }

              // Apply the update
              if (Object.keys(toReturn).length > 0) {
                subAcc.control.applyUpdate(toReturn)
              }
            })
          }
        }
      })
    } catch (err) {
      const eText = isTimeoutError(err)
        ? platformLang.timeout
        : parseError(err)
      this.accessory.logDebugWarn(`${platformLang.reqFailed}: ${eText}`)

      // Set the homebridge-ui status of the device to offline if local and error is timeout
      if (
        (this.accessory.context.isOnline || firstRun)
        && ['EHOSTUNREACH', 'timed out'].some(el => eText.includes(el))
      ) {
        this.accessory.context.isOnline = false
        this.platform.updateAccessory(this.accessory)
      }
    }
  }

  /**
   * Remember if a sensor is offline, for those that must not look safe when nothing
   * watches the room any more. They show "No Response" until they are back.
   *
   * @param {object} subAcc the accessory of the sensor
   * @param {boolean} isOffline whether the hub cannot reach it
   */
  noteOffline(subAcc, isOffline) {
    const { control } = subAcc
    if (control.isOffline === undefined || control.isOffline === isOffline) {
      return
    }
    control.isOffline = isOffline
    if (isOffline) {
      subAcc.logWarn(platformLang.repOffline)
    } else {
      subAcc.log(platformLang.repOnline)
    }
  }

  async requestSubdevices() {
    try {
      /*
        This function is unused but would be nice to find the correct payload to
        be able to request a subdevice list from the device itself rather than
        from the cloud.
      */
      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Send the request
        const res = await this.platform.sendUpdate(this.accessory, {
          namespace: 'Appliance.Hub.SubdeviceList',
          payload: {
            all: [],
          },
        })

        // Log the received data
        this.accessory.logDebug(`${platformLang.incSubDevices}: ${JSON.stringify(res.data)}`)
      })
    } catch (err) {
      const eText = parseError(err)
      this.accessory.logWarn(`${platformLang.reqFailedSubs} ${eText}`)
    }
  }

  receiveUpdate(params) {
    try {
      // Log the received data
      this.accessory.logDebug(`${platformLang.incMQTT}: ${JSON.stringify(params)}`)

      // Validate the response, checking for payload property
      if (!params.payload) {
        throw new Error('invalid response received')
      }
      const data = params.payload

      // Switches
      if (data.togglex && Array.isArray(data.togglex)) {
        data.togglex.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          const toReturn = {}
          if (hasProperty(entry, 'onoff')) {
            toReturn.state = entry.onoff
          }

          // Apply the update
          if (Object.keys(toReturn).length > 0) {
            subAcc.control.applyUpdate(toReturn)
          }
        })
      }

      // Temperature updates
      if (data.temperature && Array.isArray(data.temperature)) {
        data.temperature.forEach((entry) => {
          noteSensorHeard(this.platform.sensorReports, entry.id)

          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          const toReturn = {}
          if (hasProperty(entry, 'currentSet')) {
            toReturn.targTemperature = entry.currentSet / 10
          }
          if (hasProperty(entry, 'room')) {
            toReturn.currTemperature = entry.room / 10
          }
          if (hasProperty(entry, 'openWindow')) {
            toReturn.openWindow = entry.openWindow
          }

          // Apply the update
          if (Object.keys(toReturn).length > 0) {
            subAcc.control.applyUpdate(toReturn)
          }
        })
      }

      // Mode updates
      if (data.mode && Array.isArray(data.mode)) {
        data.mode.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          const toReturn = {}
          if (hasProperty(entry, 'state')) {
            toReturn.mode = entry.state
          }

          // Apply the update
          if (Object.keys(toReturn).length > 0) {
            subAcc.control.applyUpdate(toReturn)
          }
        })
      }

      // Water control updates (MST100 sprinkler)
      if (data.control && Array.isArray(data.control)) {
        data.control.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.subId),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          const toReturn = {}
          if (hasProperty(entry, 'onoff')) {
            toReturn.onoff = entry.onoff
          }
          if (hasProperty(entry, 'dura')) {
            toReturn.dura = entry.dura
          }

          // Apply the update
          if (Object.keys(toReturn).length > 0) {
            subAcc.control.applyUpdate(toReturn)
          }
        })
      }

      // Door and window sensor updates (MS200)
      if (data.doorWindow && Array.isArray(data.doorWindow)) {
        data.doorWindow.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          // Apply the update
          if (hasProperty(entry, 'status')) {
            subAcc.control.applyUpdate({ contact: entry.status })
            this.noteOffline(subAcc, false)
          }
        })
      }

      // MS100 readings, in tenths like the hub status uses for this sensor
      if (data.tempHum && Array.isArray(data.tempHum)) {
        data.tempHum.forEach((entry) => {
          noteSensorHeard(this.platform.sensorReports, entry.id)

          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          const toReturn = {}
          if (hasProperty(entry, 'latestTemperature')) {
            toReturn.temperature = entry.latestTemperature
          }
          if (hasProperty(entry, 'latestHumidity')) {
            toReturn.humidity = entry.latestHumidity
          }

          // Apply the update
          if (Object.keys(toReturn).length > 0) {
            subAcc.control.applyUpdate(toReturn)
          }
        })
      }

      // MS130 readings, each a list of samples with the newest first
      if (data.latest && Array.isArray(data.latest)) {
        data.latest.forEach((entry) => {
          if (!entry.subId || !entry.data) {
            return
          }
          noteSensorHeard(this.platform.sensorReports, entry.subId)

          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.subId),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          // Apply the update
          const update = ms130Update(entry.data.temp?.[0]?.value, entry.data.humi?.[0]?.value)
          if (Object.keys(update).length > 0) {
            subAcc.control.applyUpdate(update)
          }
        })
      }

      // Battery updates, as a percentage the hub works out itself
      if (data.battery && Array.isArray(data.battery)) {
        data.battery.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // Only a sensor that shows a battery in HomeKit takes one. The leak
          // sensor would warn about an update it does not recognise
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate || !subAcc.control.battService) {
            return
          }

          // Apply the update
          if (hasProperty(entry, 'value')) {
            subAcc.control.applyUpdate({ battery: entry.value })
          }
        })
      }

      // Smoke alarm updates (GS559A, MA151)
      if (data.smokeAlarm && Array.isArray(data.smokeAlarm)) {
        data.smokeAlarm.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          // Apply the update
          if (hasProperty(entry, 'status')) {
            subAcc.control.applyUpdate({ smoke: entry.status })
            this.noteOffline(subAcc, false)
          }
        })
      }

      // Leak sensor updates
      if (data.waterLeak && Array.isArray(data.waterLeak)) {
        data.waterLeak.forEach((entry) => {
          // Check whether the homebridge accessory this relates to exists
          const subAcc = this.devicesInHB.get(
            this.platform.api.hap.uuid.generate(this.accessory.context.serialNumber + entry.id),
          )

          // No need to continue if the accessory doesn't exist nor the receiver function
          if (!subAcc || !subAcc.control || !subAcc.control.applyUpdate) {
            return
          }

          // Apply the update
          if (Object.keys(entry).length > 0) {
            subAcc.control.applyUpdate(entry)
            this.noteOffline(subAcc, false)
          }
        })
      }
    } catch (err) {
      this.accessory.logWarn(`${platformLang.refFailed} ${parseError(err)}`)
    }
  }
}
