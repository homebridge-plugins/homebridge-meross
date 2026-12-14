import PQueue from 'p-queue'

import mqttClient from '../connection/mqtt.js'
import platformConsts from '../utils/constants.js'
import { hasProperty, isTimeoutError, parseError } from '../utils/functions.js'
import platformLang from '../utils/lang-en.js'

// Asks the device for the readings of every channel at once
const ALL_CHANNELS = 65535

/**
 * An energy monitor like the EM16P. It measures the power on each of its
 * channels and has nothing to switch. HomeKit has no power sensor, so each
 * channel is shown as an outlet tile that is on while the channel uses more
 * than the 'in use' threshold. That lets a Home automation react to a circuit
 * starting or stopping. The Eve app shows the readings themselves.
 */
export default class {
  constructor(platform, accessory) {
    // Set up variables from the platform
    this.eveChar = platform.eveChar
    this.hapChar = platform.api.hap.Characteristic
    this.hapServ = platform.api.hap.Service
    this.platform = platform

    // Set up variables from the accessory
    this.accessory = accessory
    this.name = accessory.displayName
    this.inUsePowerThreshold = accessory.context.options?.inUsePowerThreshold
      || platformConsts.defaultValues.inUsePowerThreshold
    const cloudRefreshRate = hasProperty(platform.config, 'cloudRefreshRate')
      ? platform.config.cloudRefreshRate
      : platformConsts.defaultValues.cloudRefreshRate
    const localRefreshRate = hasProperty(platform.config, 'refreshRate')
      ? platform.config.refreshRate
      : platformConsts.defaultValues.refreshRate
    this.pollInterval = accessory.context.connection === 'local'
      ? localRefreshRate
      : cloudRefreshRate

    // The tiles for each channel, by channel number, and their last readings
    this.channels = new Map()

    // Remove the tiles of any channels the user has hidden
    this.accessory.services
      .filter(service => this.channelOf(service) !== null && this.isHidden(this.channelOf(service)))
      .forEach(service => this.accessory.removeService(service))

    // Pick up the tiles kept from before, so they show readings straight away
    this.accessory.services
      .filter(service => this.channelOf(service) !== null)
      .forEach(service => this.setupChannel(this.channelOf(service)))

    // Create the queue used for sending device requests
    this.queue = new PQueue({
      concurrency: 1,
      interval: 250,
      intervalCap: 1,
      timeout: 10000,
      throwOnTimeout: true,
    })

    // Set up the mqtt client for cloud devices to send and receive device updates
    if (accessory.context.connection !== 'local') {
      this.accessory.mqtt = new mqttClient(platform, this.accessory)
      this.accessory.mqtt.connect()
    }

    // Always request a device update on startup, then start the interval for polling
    setTimeout(() => this.requestUpdate(true), 2000)
    this.accessory.refreshInterval = setInterval(
      () => this.requestUpdate(),
      this.pollInterval * 1000,
    )

    // Readings are asked for every minute, like the power readings of a plug
    setTimeout(() => this.requestPowerReadings(), 5000)
    this.accessory.powerInterval = setInterval(() => this.requestPowerReadings(), 60000)

    // Output the customised options to the log
    const opts = JSON.stringify({
      connection: this.accessory.context.connection,
      hideChannels: this.accessory.context.options?.hideChannels || '',
      inUsePowerThreshold: this.inUsePowerThreshold,
    })
    platform.log('[%s] %s %s.', this.name, platformLang.devInitOpts, opts)
  }

  /**
   * The channel number a tile belongs to, or null for any other service.
   */
  channelOf(service) {
    const match = /^channel(\d+)$/.exec(service.subtype || '')
    return match
      ? Number(match[1])
      : null
  }

  isHidden(channel) {
    return (this.platform.hideChannels || []).includes(this.accessory.context.serialNumber + channel)
  }

  /**
   * The name a new tile gets. A channel the owner named in the Meross app keeps
   * that name. The app's own placeholder names, like 'em_channel_3', are not
   * worth showing, so those become 'Channel 3'.
   */
  channelName(channel) {
    const given = this.accessory.context.channelNames?.[channel]
    return given && !/^em_channel_\d+$/i.test(given)
      ? given
      : `Channel ${channel}`
  }

  setupChannel(channel) {
    if (this.channels.has(channel)) {
      return this.channels.get(channel)
    }

    // Find the tile for this channel, or add it if it is new
    const subtype = `channel${channel}`
    let service = this.accessory.getServiceById(this.hapServ.Outlet, subtype)
    if (!service) {
      const name = this.channelName(channel)
      service = this.accessory.addService(this.hapServ.Outlet, name, subtype)
      service.addCharacteristic(this.hapChar.ConfiguredName)
      service.updateCharacteristic(this.hapChar.ConfiguredName, name)
    }

    // Add the in use and Eve characteristics
    ;[
      this.hapChar.OutletInUse,
      this.eveChar.CurrentConsumption,
      this.eveChar.TotalConsumption,
      this.eveChar.Voltage,
      this.eveChar.ElectricCurrent,
    ].forEach((char) => {
      if (!service.testCharacteristic(char)) {
        service.addCharacteristic(char)
      }
    })

    const entry = {
      service,
      inUse: service.getCharacteristic(this.hapChar.On).value,
    }

    // Nothing can be switched, so a tap is put back to what the readings say
    service.getCharacteristic(this.hapChar.On).onSet(() => {
      this.accessory.log(`[${this.channelName(channel)}] ${platformLang.emReadOnly}`)
      setTimeout(() => service.updateCharacteristic(this.hapChar.On, entry.inUse), 1000)
    })

    this.channels.set(channel, entry)
    return entry
  }

  async requestUpdate(firstRun = false) {
    try {
      await this.queue.add(async () => {
        const res = await this.platform.sendUpdate(this.accessory, {
          namespace: 'Appliance.System.All',
          payload: {},
        })

        // Log the received data
        this.accessory.logDebug(`${platformLang.incPoll}: ${JSON.stringify(res.data)}`)

        // Check the response is in a useful format
        const system = res.data?.payload?.all?.system
        if (!system) {
          return
        }

        // A flag to check if we need to update the accessory context
        let needsUpdate = false

        // Mac address and hardware don't change regularly so only get on first poll
        if (firstRun && system.hardware) {
          this.accessory.context.macAddress = system.hardware.macAddress?.toUpperCase()
          this.accessory.context.hardware = system.hardware.version
        }

        // Check for an IP change each and every time the device is polled
        if (system.firmware) {
          if (this.accessory.context.ipAddress !== system.firmware.innerIp) {
            this.accessory.context.ipAddress = system.firmware.innerIp
            needsUpdate = true
          }
          if (firstRun) {
            this.accessory.context.firmware = system.firmware.version
          }
        }

        // Get the cloud online status of the device
        if (system.online) {
          const isOnline = system.online.status === 1
          if (this.accessory.context.isOnline !== isOnline) {
            this.accessory.context.isOnline = isOnline
            needsUpdate = true
          }
        }

        // Update the accessory cache if anything has changed
        if (needsUpdate || firstRun) {
          this.platform.updateAccessory(this.accessory)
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

  async requestPowerReadings() {
    try {
      await this.queue.add(async () => {
        // A payload means the request would be sent as a SET, so say GET
        const res = await this.platform.sendUpdate(this.accessory, {
          method: 'GET',
          namespace: 'Appliance.Control.ElectricityX',
          payload: {
            electricity: { channel: ALL_CHANNELS },
          },
        })

        // Log the received data
        this.accessory.logDebug(`${platformLang.incPoll}: ${JSON.stringify(res.data)}`)
        this.applyReadings(res.data?.payload?.electricity)
      })
    } catch (err) {
      const eText = isTimeoutError(err)
        ? platformLang.timeout
        : parseError(err)
      this.accessory.logDebugWarn(`${platformLang.powerFail} ${eText}`)
    }
  }

  receiveUpdate(params) {
    try {
      // Log the received data
      this.accessory.logDebug(`${platformLang.incMQTT}: ${JSON.stringify(params)}`)
      if (params.header?.namespace === 'Appliance.Control.ElectricityX') {
        this.applyReadings(params.payload?.electricity)
      }
    } catch (err) {
      this.accessory.logWarn(`${platformLang.refFailed} ${parseError(err)}`)
    }
  }

  /**
   * Apply the readings of one or more channels. The device gives power in mW,
   * voltage in mV, current in mA and this month's energy in Wh.
   */
  applyReadings(readings) {
    const list = Array.isArray(readings)
      ? readings
      : readings
        ? [readings]
        : []

    list.forEach((reading) => {
      const channel = Number(reading?.channel)
      if (!Number.isInteger(channel) || channel < 1 || channel === ALL_CHANNELS || this.isHidden(channel)) {
        return
      }
      const entry = this.setupChannel(channel)
      const { service } = entry
      const label = `[${this.channelName(channel)}]`

      if (hasProperty(reading, 'power')) {
        // A circuit feeding power back, like solar, reads below zero. Eve
        // cannot show that, so it shows as zero and the tile as not in use
        const watts = Math.max(0, Math.round(reading.power / 10) / 100)
        if (entry.watts !== watts) {
          entry.watts = watts
          service.updateCharacteristic(this.eveChar.CurrentConsumption, watts)
          this.accessory.logDebug(`${label} ${platformLang.curPower} [${watts}W]`)
        }

        const inUse = watts > this.inUsePowerThreshold
        if (entry.inUse !== inUse) {
          entry.inUse = inUse
          service.updateCharacteristic(this.hapChar.On, inUse)
          service.updateCharacteristic(this.hapChar.OutletInUse, inUse)
          this.accessory.log(`${label} ${platformLang.curInUse} [${inUse ? 'yes' : 'no'}]`)
        }
      }

      if (hasProperty(reading, 'voltage')) {
        const volts = Math.max(0, Math.round(reading.voltage / 100) / 10)
        if (entry.volts !== volts) {
          entry.volts = volts
          service.updateCharacteristic(this.eveChar.Voltage, volts)
          this.accessory.logDebug(`${label} ${platformLang.curVolt} [${volts}V]`)
        }
      }

      if (hasProperty(reading, 'current')) {
        const amps = Math.max(0, Math.round(reading.current / 10) / 100)
        if (entry.amps !== amps) {
          entry.amps = amps
          service.updateCharacteristic(this.eveChar.ElectricCurrent, amps)
        }
      }

      if (hasProperty(reading, 'mConsume')) {
        // This month's energy, which the device starts again each month
        const kWh = Math.max(0, Math.round(reading.mConsume) / 1000)
        if (entry.kWh !== kWh) {
          entry.kWh = kWh
          service.updateCharacteristic(this.eveChar.TotalConsumption, kWh)
        }
      }
    })
  }
}
