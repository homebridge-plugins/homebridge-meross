import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import process from 'node:process'

import axios from 'axios'
import storage from 'node-persist'

import httpClient from './connection/http.js'
import deviceTypes from './device/index.js'
import eveService from './fakegato/fakegato-history.js'
import platformConsts from './utils/constants.js'
import platformChars from './utils/custom-chars.js'
import eveChars, { currentConsumptionUUID } from './utils/eve-chars.js'
import { generateRandomString, hasProperty, parseDeviceHost, parseError, toLogText } from './utils/functions.js'
import platformLang from './utils/lang-en.js'
import { endNoResponse, showNoResponse } from './utils/no-response.js'

const require = createRequire(import.meta.url)
const plugin = require('../package.json')

export default class {
  constructor(log, config, api) {
    if (!log || !api) {
      return
    }

    // Begin plugin initialisation
    try {
      this.api = api
      this.log = log
      this.cloudClient = false
      this.deviceConf = {}
      this.devicesInHB = new Map()
      this.waitingAccessories = new Set() // restored, but their device is not set up yet
      this.hideChannels = []
      this.hideMasters = []
      this.ignoredDevices = []
      this.localUUIDs = []

      // When each device was last known to be there, for a plug that works on
      // the temperature of one of them
      this.sensorReports = new Map()

      // Make sure user is running Homebridge v1.4 or above
      if (!api?.versionGreaterOrEqual('1.4.0')) {
        throw new Error(platformLang.hbVersionFail)
      }

      // Check the user has configured the plugin
      if (!config) {
        throw new Error(platformLang.pluginNotConf)
      }

      // Log some environment info for debugging
      this.log(
        '%s v%s | System %s | Node %s | HB v%s | HAPNodeJS v%s...',
        platformLang.initialising,
        plugin.version,
        process.platform,
        process.version,
        api.serverVersion,
        api.hap.HAPLibraryVersion(),
      )

      // Apply the user's configuration
      this.config = platformConsts.defaultConfig
      this.applyUserConfig(config)

      // Set up the Homebridge events
      this.api.on('didFinishLaunching', () => this.pluginSetup())
      this.api.on('shutdown', () => this.pluginShutdown())
    } catch (err) {
      // Catch any errors during initialisation
      const eText = parseError(err, [platformLang.hbVersionFail, platformLang.pluginNotConf])
      log.warn('***** %s. *****', platformLang.disabling)
      log.warn('***** %s. *****', eText)
    }
  }

  applyUserConfig(config) {
    // These shorthand functions save line space during config parsing
    const logDefault = (k, def) => {
      this.log.warn('%s [%s] %s %s.', platformLang.cfgItem, k, platformLang.cfgDef, def)
    }
    const logDuplicate = (k) => {
      this.log.warn('%s [%s] %s.', platformLang.cfgItem, k, platformLang.cfgDup)
    }
    const logIgnore = (k) => {
      this.log.warn('%s [%s] %s.', platformLang.cfgItem, k, platformLang.cfgIgn)
    }
    const logIgnoreItem = (k) => {
      this.log.warn('%s [%s] %s.', platformLang.cfgItem, k, platformLang.cfgIgnItem)
    }
    const logIncrease = (k, min) => {
      this.log.warn('%s [%s] %s %s.', platformLang.cfgItem, k, platformLang.cfgLow, min)
    }
    const logDecrease = (k, max) => {
      this.log.warn('%s [%s] %s %s.', platformLang.cfgItem, k, platformLang.cfgHigh, max)
    }
    const logQuotes = (k) => {
      this.log.warn('%s [%s] %s.', platformLang.cfgItem, k, platformLang.cfgQts)
    }
    const logRemove = (k) => {
      this.log.warn('%s [%s] %s.', platformLang.cfgItem, k, platformLang.cfgRmv)
    }

    // Begin applying the user's config
    Object.entries(config).forEach((entry) => {
      const [key, val] = entry
      switch (key) {
        case 'babyDevices':
        case 'diffuserDevices':
        case 'fanDevices':
        case 'garageDevices':
        case 'humidifierDevices':
        case 'lightDevices':
        case 'multiDevices':
        case 'purifierDevices':
        case 'rollerDevices':
        case 'sensorDevices':
        case 'singleDevices':
        case 'thermostatDevices':
          if (Array.isArray(val) && val.length > 0) {
            val.forEach((x) => {
              if (!(x.serialNumber && x.name)) {
                logIgnoreItem(key)
                return
              }
              if (
                !x.ignoreDevice
                && !(
                  (config.connection !== 'local' && x.connection !== 'local')
                  || (config.connection !== 'local' && x.connection === 'local' && x.deviceUrl)
                  || (config.connection === 'local' && x.model && x.deviceUrl)
                  // Its own setting goes first, so it does not need an address
                  || (config.connection === 'local' && ['cloud', 'default'].includes(x.connection))
                  // A hub only works through the cloud, so it never has an address
                  || (config.connection === 'local' && key === 'sensorDevices')
                )
              ) {
                logIgnoreItem(key)
                return
              }
              const id = x.serialNumber.toLowerCase().replace(/[^a-z\d]+/g, '')
              if (Object.keys(this.deviceConf).includes(id)) {
                logDuplicate(`${key}.${id}`)
                return
              }
              const entries = Object.entries(x)
              // An entry with just a serial number carries nothing; two keys
              // (serial number plus name) is kept, as that is what the UI
              // device picker creates for users to build on
              if (entries.length < 2) {
                logRemove(`${key}.${id}`)
                return
              }
              this.deviceConf[id] = {}
              entries.forEach((subEntry) => {
                const [k, v] = subEntry
                switch (k) {
                  case 'adaptiveLightingShift':
                  case 'brightnessStep':
                  case 'garageDoorOpeningTime':
                  case 'inUsePowerThreshold':
                  case 'lowBattThreshold': {
                    if (typeof v === 'string') {
                      logQuotes(`${key}.${id}.${k}`)
                    }
                    const intVal = Number.parseInt(v, 10)
                    if (Number.isNaN(intVal)) {
                      logDefault(`${key}.${id}.${k}`, platformConsts.defaultValues[k])
                      this.deviceConf[id][k] = platformConsts.defaultValues[k]
                    } else if (intVal < platformConsts.minValues[k]) {
                      logIncrease(`${key}.${id}.${k}`, platformConsts.minValues[k])
                      this.deviceConf[id][k] = platformConsts.minValues[k]
                    } else if (platformConsts.maxValues[k] !== undefined && intVal > platformConsts.maxValues[k]) {
                      logDecrease(`${key}.${id}.${k}`, platformConsts.maxValues[k])
                      this.deviceConf[id][k] = platformConsts.maxValues[k]
                    } else {
                      this.deviceConf[id][k] = intVal
                    }
                    break
                  }
                  case 'connection':
                  case 'showAs': {
                    const inSet = platformConsts.allowed[k].includes(v)
                    if (typeof v !== 'string' || !inSet) {
                      logIgnore(`${key}.${id}.${k}`)
                    } else {
                      this.deviceConf[id][k] = v === 'default'
                        ? platformConsts.defaultValues[k]
                        : v
                    }
                    break
                  }
                  case 'deviceUrl': {
                    if (typeof v !== 'string' || v === '') {
                      logIgnore(`${key}.${id}.${k}`)
                      break
                    }

                    // A device given an address stays a local device even when
                    // the address is unusable. Dropping it from the local list
                    // made the clean-up remove its accessory, and the user lost
                    // its room and automations in HomeKit. The address itself is
                    // ignored, so no request is built from it
                    this.localUUIDs.push(id)
                    const host = parseDeviceHost(v)
                    if (host) {
                      this.deviceConf[id][k] = host
                    } else {
                      logIgnore(`${key}.${id}.${k}`)
                    }
                    break
                  }
                  case 'firmwareRevision':
                  case 'ignoreSubdevices':
                  case 'model':
                  case 'name':
                  case 'serialNumber':
                  case 'temperatureSource':
                  case 'userkey':
                    if (typeof v !== 'string' || v === '') {
                      logIgnore(`${key}.${id}.${k}`)
                    } else {
                      this.deviceConf[id][k] = v.trim()
                    }
                    break
                  case 'hideChannels': {
                    if (typeof v !== 'string' || v === '') {
                      logIgnore(`${key}.${id}.${k}`)
                    } else {
                      const channels = v.split(',')
                      channels.forEach((channel) => {
                        this.hideChannels.push(id + channel.replace(/\D+/g, ''))
                        this.deviceConf[id][k] = v
                      })
                    }
                    break
                  }
                  case 'ignoreDevice':
                    if (typeof v === 'string') {
                      logQuotes(`${key}.${id}.${k}`)
                    }
                    if (!!v && v !== 'false') {
                      this.ignoredDevices.push(id)
                    }
                    break
                  case 'hideLight':
                  case 'reversePolarity':
                    if (typeof v === 'string') {
                      logQuotes(`${key}.${id}.${k}`)
                    }
                    this.deviceConf[id][k] = v === 'false'
                      ? false
                      : !!v
                    break
                  default:
                    logRemove(`${key}.${id}.${k}`)
                }
              })
            })
          } else {
            logIgnore(key)
          }
          break
        case 'cloudRefreshRate':
        case 'refreshRate': {
          if (typeof val === 'string') {
            logQuotes(key)
          }
          const intVal = Number.parseInt(val, 10)
          if (Number.isNaN(intVal)) {
            logDefault(key, platformConsts.defaultValues[key])
          } else if (intVal !== 0 && intVal < platformConsts.minValues[key]) {
            logIncrease(key, platformConsts.minValues[key])
          } else if (intVal === 0 || intVal > 600) {
            this.config[key] = 600
          } else {
            this.config[key] = intVal
          }
          break
        }
        case 'connection': {
          const inSet = platformConsts.allowed[key].includes(val)
          if (typeof val !== 'string' || !inSet) {
            logIgnore(key)
          } else {
            this.config[key] = val === 'default'
              ? platformConsts.defaultValues[key]
              : val
          }
          break
        }
        case 'disableDeviceLogging':
        case 'ignoreHKNative':
        case 'ignoreMatter':
        case 'showUserKey':
          if (typeof val === 'string') {
            logQuotes(key)
          }
          this.config[key] = val === 'false'
            ? false
            : !!val
          break
        case 'domain':
        case 'mfaCode':
        case 'password':
        case 'username':
          if (typeof val !== 'string') {
            logIgnore(key)
          } else {
            this.config[key] = val
          }
          break
        case 'name':
        case 'platform':
          break
        case 'userkey':
          if (typeof val !== 'string') {
            logIgnore(key)
          } else {
            const userkey = val.toLowerCase().replace(/[^a-z\d]+/g, '')
            if (userkey.length === 32) {
              this.config[key] = userkey
            } else {
              logIgnore(key)
            }
          }
          break
        default:
          logRemove(key)
          break
      }
    })
  }

  async pluginSetup() {
    // Plugin has finished initialising so now onto setup
    try {
      // Log that the plugin initialisation has been successful
      this.log('%s.', platformLang.initialised)

      // Sort out some logging functions
      // Homebridge already decides whether debug lines are shown, and it gets it
      // right in a child bridge too. This used to work it out for itself by
      // looking for `-D` in the plugin's own process arguments, which a child
      // bridge does not receive unless that bridge has its own debug setting
      // turned on - so debug logging silently disappeared for anyone running the
      // plugin in a child bridge with debug enabled globally.
      //
      // `debugWarn` has no equivalent on Homebridge's logger, so it goes out as
      // a debug line too rather than being invented here.
      this.log.debugWarn = (...args) => this.log.debug(...args)

      // Require any libraries that the accessory instances use
      this.cusChar = new platformChars(this.api)
      this.eveChar = new eveChars(this.api)
      this.eveService = eveService(this.api)

      const cachePath = join(this.api.user.storagePath(), '/bwp91_cache')

      // Create folders if they don't exist
      if (!existsSync(cachePath)) {
        mkdirSync(cachePath)
      }

      // Persist files are used to store device info that can be used by my other plugins
      try {
        this.storageData = storage.create({
          dir: cachePath,
          forgiveParseErrors: true,
        })
        await this.storageData.init()
        this.storageClientData = true
      } catch (err) {
        this.log.debugWarn('%s %s.', platformLang.storageSetupErr, parseError(err))
      }

      // If the user has configured cloud username and password then get a device list
      this.accountDetails = {}
      let cloudDevices = []
      let cloudListFetched = false
      let cloudRequest
      try {
        if (!this.config.username || !this.config.password) {
          throw new Error(platformLang.missingCreds)
        }

        // This keeps trying for as long as Meross cannot be reached. With a user
        // key the local devices can work without it, so those do not wait
        const cloudDown = new Promise((resolve) => {
          this.cloudIsDown = () => resolve(false)
        })
        cloudRequest = this.getCloudDevices()
        const devices = await (this.config.userkey
          ? Promise.race([cloudRequest, cloudDown])
          : cloudRequest)

        if (devices) {
          // Initialise the cloud configured devices into Homebridge
          cloudDevices = devices
          cloudListFetched = true
          cloudDevices.forEach(device => this.initialiseDevice(device))
        }
      } catch (err) {
        this.disableCloud(err)
        cloudRequest = undefined
      }

      // Check if a user key has been configured if the credentials aren't present
      if (!cloudListFetched) {
        if (this.config.userkey) {
          // Initialise the local configured devices into Homebridge
          this.accountDetails = {
            key: this.config.userkey,
          }
          const localDevices = this.initialiseLocalDevices()
          if (cloudRequest) {
            this.addCloudDevicesLater(cloudRequest, localDevices)
          }
        } else {
          // Cloud client disabled and no user key - plugin will be useless
          throw new Error(platformLang.noCredentials)
        }
      }

      // An empty list can be a mistake of Meross, and acting on it would remove
      // everything. So it does not count while there are accessories
      const isListKnown = cloudListFetched && !this.cloudClient.isAccountEmpty
      if (cloudListFetched && !isListKnown && this.devicesInHB.size > 0) {
        this.log.warn('[HTTP] %s.', platformLang.emptyDevices)
      }

      // Check for redundant accessories or those that have been ignored but exist
      this.devicesInHB.forEach((accessory) => {
        if (this.isRedundant(accessory, isListKnown ? cloudDevices : undefined)) {
          this.removeAccessory(accessory)
        }
      })

      // Setup successful
      this.log('%s.', platformLang.complete)
    } catch (err) {
      // Catch any errors during setup
      const eText = parseError(err, [platformLang.noCredentials])
      this.log.warn('***** %s. *****', platformLang.disabling)
      this.log.warn('***** %s. *****', eText)
      this.pluginShutdown()
    }
  }

  /**
   * Whether the device of an accessory is gone, or hidden by the user. Its room and
   * automations in HomeKit are lost with it, so without proof it stays.
   *
   * @param {object} accessory the accessory
   * @param {object[]} [cloudDevices] the devices on the account, if those are known
   * @returns {boolean} whether to remove it
   */
  isRedundant(accessory, cloudDevices) {
    const { connection, serialNumber } = accessory.context
    const isOnAccount = cloudDevices?.some(device => device.uuid === serialNumber)

    // The user hides a device with its own setting, also a local one with an address
    if (this.ignoredDevices.includes(serialNumber?.toLowerCase())) {
      return true
    }

    switch (connection) {
      case 'cloud':
      case 'hybrid':
        // Only a list that actually arrived says anything about what is on the
        // account. When the login or the device request failed, an owner with a
        // user key set reaches this code too - so one bad morning at Meross used
        // to wipe their whole setup out of HomeKit, rooms, scenes and automations
        // included.
        return isOnAccount === false
      case 'local':
        // With "Force Local Control", a device on the account is local as well,
        // also when the user has not given its address yet
        if (isOnAccount || this.localUUIDs.includes(serialNumber?.toLowerCase())) {
          return false
        }
        // Without a login, the devices in the config are all there are
        return Boolean(cloudDevices) || !this.config.username || !this.config.password
      default:
        // Should never happen
        return true
    }
  }

  /**
   * Get the devices from the account, with the saved login if there is one.
   */
  async getCloudDevices() {
    // Try and get token from the cache to get a device list
    try {
      const storedData = await this.storageData.getItem('Meross_All_Devices_temp')
      const splitData = storedData?.split(':::')
      if (!Array.isArray(splitData) || splitData.length !== 5) {
        throw new Error(platformLang.accTokenNoExist)
      }
      if (splitData[0] !== this.config.username) {
        // Username has changed so throw error to generate new token
        throw new Error(platformLang.accTokenUserChange)
      }

      const accountDetails = {
        key: splitData[1],
        token: splitData[2],
        userId: splitData[3],
        domain: splitData[4],
      }
      this.accountDetails = accountDetails

      this.log.debug('[HTTP] %s.', platformLang.accTokenFromCache)

      const client = new httpClient(this)
      const devices = await client.getDevices()
      this.cloudClient = client
      this.accountDetails = accountDetails
      return devices
    } catch (err) {
      this.log.warn('[HTTP] %s %s.', platformLang.accTokenFail, parseError(err, [
        platformLang.accTokenUserChange,
        platformLang.accTokenNoExist,
        platformLang.accTokenInvalid,
      ]))

      // The saved login is replaced once the new one works, and is kept until
      // then. Without it, an account with a login code would need a new code
      const client = new httpClient(this)
      const accountDetails = await client.login()
      const devices = await client.getDevices()
      this.cloudClient = client
      this.accountDetails = accountDetails
      return devices
    }
  }

  disableCloud(err) {
    const eText = parseError(err, [platformLang.mfaFail, platformLang.missingCreds, platformLang.accTokenInvalid])
    this.log.warn('%s %s.', platformLang.disablingCloud, eText)
    this.cloudClient = false
  }

  /**
   * Set up the local devices from the config, without the cloud.
   *
   * @returns {string[]} the ids that were set up
   */
  initialiseLocalDevices() {
    const initialised = []
    Object.entries(this.deviceConf)
      .filter(([id]) => this.localUUIDs.includes(id) && !this.ignoredDevices.includes(id))
      .forEach(([id, device]) => {
        // Only the cloud could tell the model
        if (!device.model) {
          this.log.warn('[%s] %s.', device.name, platformLang.missingModal)
          return
        }

        // Rename some properties to fit the format of a cloud device
        // Local devices don't have the uuid already set
        device.uuid = device.serialNumber
        device.deviceType = device.model.toUpperCase().replace(/-+/g, '')
        device.devName = device.name
        device.channels = []

        // Retrieve how many channels this device has
        const garageCount = device.deviceType === 'MSG200'
          ? 3
          : 1
        const channelCount = platformConsts.models.switchMulti[device.deviceType] || garageCount

        // Create a list of channels to fit the format of a cloud device
        if (channelCount > 1) {
          for (let index = 0; index <= channelCount; index += 1) {
            device.channels.push({})
          }
        }
        this.initialiseDevice(device)

        // A hub needs the cloud, so it is set up again once that can be reached
        if (!platformConsts.noLocalControl.includes(device.deviceType)) {
          initialised.push(id)
        }
      })
    return initialised
  }

  /**
   * Set up the devices from the account once Meross can be reached, except for
   * the local ones that are already running.
   */
  async addCloudDevicesLater(cloudRequest, localDevices) {
    try {
      const devices = await cloudRequest
      if (this.isShuttingDown) {
        return
      }
      devices
        .filter(device => !localDevices.includes(device.uuid.toLowerCase()))
        .forEach(device => this.initialiseDevice(device))
    } catch (err) {
      if (this.isShuttingDown) {
        return
      }
      this.disableCloud(err)
      this.accountDetails = {
        key: this.config.userkey,
      }
    }
  }

  pluginShutdown() {
    // A function that is called when the plugin fails to load or Homebridge restarts
    this.isShuttingDown = true
    try {
      // Stop every accessory's timers. Only the mqtt disconnect needs a cloud
      // client: this whole block used to sit behind that check, so a local-only
      // setup - no username or password, just a user key - kept polling every
      // device while Homebridge was tearing down, and kept the process alive
      this.devicesInHB.forEach((accessory) => {
        if (this.cloudClient && accessory.mqtt) {
          accessory.mqtt.disconnect()
        }
        if (accessory.refreshInterval) {
          clearInterval(accessory.refreshInterval)
        }
        if (accessory.powerInterval) {
          clearInterval(accessory.powerInterval)
        }
        accessory.control?.stopExtremePolling?.()
      })
    } catch (err) {
      // No need to show errors at this point
    }
  }

  applyAccessoryLogging(accessory) {
    // Prefer the configured label for logs only. Never rename HomeKit accessories.
    const configuredName = accessory.context.options?.name
    const logName = typeof configuredName === 'string'
      && configuredName.trim()
      ? configuredName.trim()
      : accessory.displayName

    accessory.logName = logName

    // Debug lines always go to Homebridge's debug logger, which prints them only
    // when debug is on - so there is nothing to decide here. Working it out from
    // the process arguments instead is what lost debug logging entirely for
    // anyone running the plugin in a child bridge.
    accessory.logDebug = msg => this.log.debug('[%s] %s.', logName, msg)
    accessory.logDebugWarn = accessory.logDebug

    if (this.config.disableDeviceLogging) {
      accessory.log = () => {}
      accessory.logWarn = () => {}
      return
    }

    accessory.log = msg => this.log('[%s] %s.', logName, msg)
    accessory.logWarn = msg => this.log.warn('[%s] %s.', logName, msg)
  }

  async initialiseDevice(device) {
    try {
      // Get any user configured entry for this device
      const deviceConf = this.deviceConf[device.uuid.toLowerCase()] || {}

      // Generate a unique id for the accessory
      const hbUUID = this.api.hap.uuid.generate(device.uuid)
      device.firmware = deviceConf.firmwareRevision || device.fmwareVersion
      device.hbDeviceId = device.uuid
      device.model = device.deviceType.toUpperCase().replace(/-+/g, '')

      // Resolve 'default' connection to 'hybrid' so switch statements match correctly
      const connSetting = deviceConf.connection || this.config.connection
      const hasAddressSetting = this.localUUIDs.includes(device.uuid.toLowerCase())
      let connection = hasAddressSetting
        ? 'local'
        : connSetting === 'default'
          ? 'hybrid'
          : connSetting

      // A hub cannot be reached locally, whatever the settings say. Without the
      // cloud its smoke and leak sensors would never change, and look safe
      if (connection === 'local' && platformConsts.noLocalControl.includes(device.model)) {
        connection = 'cloud'
      }

      // Without an address there is no way to reach it. An accessory from before
      // stays in HomeKit with "No Response", and a new one would be of no use
      if (connection === 'local' && !hasAddressSetting) {
        this.log.warn('[%s] [%s] %s.', device.devName, device.uuid, platformLang.noInitNoIP)
        return
      }

      // Add context information for the plugin-ui and instance to use
      const context = {
        channel: 0,
        channelCount: device.channels.length,
        connection,
        deviceUrl: deviceConf.deviceUrl,
        domain: device.domain,
        firmware: device.firmware,
        hidden: false,
        isOnline: false,
        model: device.model,
        options: deviceConf,
        serialNumber: device.uuid,
        userkey: deviceConf.userkey || this.accountDetails.key,
      }

      // Find the correct instance determined by the device model
      let accessory
      if (platformConsts.models.switchSingle.includes(device.model)) {
        /**
         **************
         SWITCHES (SINGLE)
         ***************
         */
        // Set up the accessory and instance
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        switch (deviceConf.showAs) {
          case 'cooler':
            accessory.control = new deviceTypes.deviceCoolerSingle(this, accessory)
            break
          case 'heater':
            accessory.control = new deviceTypes.deviceHeaterSingle(this, accessory)
            break
          case 'outlet':
            accessory.control = new deviceTypes.deviceOutletSingle(this, accessory)
            break
          case 'purifier':
            accessory.control = new deviceTypes.devicePurifierSingle(this, accessory)
            break
          default:
            accessory.control = new deviceTypes.deviceSwitchSingle(this, accessory)
        }
        /** */
      } else if (hasProperty(platformConsts.models.switchMulti, device.model)) {
        /**
         *************
         SWITCHES (MULTI)
         **************
         */
        // If the user has enabled the option to configure multi-outlet devices as power strips
        if (deviceConf.showAs === 'power-strip') {
          // Set up the main power strip accessory
          accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
          accessory.context = {
            ...accessory.context,
            ...context,
            channels: device.channels,
          }
          this.applyAccessoryLogging(accessory)
          accessory.control = new deviceTypes.devicePowerStrip(this, accessory)

          // Check to see if there are any leftover accessory instances from before enabling this option
          for (let i = 0; i <= 7; i += 1) {
            const uuidSub = device.uuid + i
            const hbUUIDSub = this.api.hap.uuid.generate(uuidSub)
            if (this.devicesInHB.has(hbUUIDSub)) {
              this.removeAccessory(this.devicesInHB.get(hbUUIDSub))
            }
          }
        } else {
          // Check to see if we need to remove any leftover power strip accessory instances
          if (this.devicesInHB.has(hbUUID)) {
            this.removeAccessory(this.devicesInHB.get(hbUUID))
          }

          // Loop through the channels
          device.channels.forEach((channel, index) => {
            const subdeviceObj = { ...device }
            const extraContext = {}

            // Generate the Homebridge UUID from the device uuid and channel index
            const uuidSub = device.uuid + index
            subdeviceObj.hbDeviceId = uuidSub
            const hbUUIDSub = this.api.hap.uuid.generate(uuidSub)

            // Supply a device name for the channel accessories
            if (index > 0) {
              subdeviceObj.devName = channel.devName || `${device.devName} SW${index}`
            }

            // Check if the user has chosen to hide any channels for this device
            let subAcc
            if (this.hideChannels.includes(device.uuid + index)) {
              // The user has hidden this channel so if it exists then remove it
              if (this.devicesInHB.has(hbUUIDSub)) {
                this.removeAccessory(this.devicesInHB.get(hbUUIDSub))
              }

              // If this is the main channel then add it to the array of hidden masters
              if (index === 0) {
                this.hideMasters.push(device.uuid)

                // Add the sub accessory, but hidden, to Homebridge
                extraContext.hidden = true
                subAcc = this.addAccessory(subdeviceObj, true)
              } else {
                return
              }
            } else {
              // The user has not hidden this channel
              subAcc = this.takeAccessory(hbUUIDSub) || this.addAccessory(subdeviceObj)
            }

            // Add the context information to the accessory
            extraContext.channel = index
            subAcc.context = {
              ...subAcc.context,
              ...context,
              ...extraContext,
            }
            this.applyAccessoryLogging(subAcc)

            // Create the device type instance for this accessory
            switch (deviceConf.showAs) {
              case 'outlet':
                subAcc.control = new deviceTypes.deviceOutletMulti(this, subAcc)
                break
              default:
                subAcc.control = new deviceTypes.deviceSwitchMulti(this, subAcc)
                break
            }

            // This is used for later in this function for logging
            if (index === 0) {
              accessory = subAcc
            } else {
              // Update any changes to the accessory to the platform
              this.saveAccessoryUpdate(subAcc)
            }
          })
        }
        /** */
      } else if (platformConsts.models.lightDimmer.includes(device.model)) {
        /**
         ************
         LIGHTS (DIMMER)
         *************
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceLightDimmer(this, accessory)
        /** */
      } else if (platformConsts.models.lightRGB.includes(device.model)) {
        /**
         *********
         LIGHTS (RGB)
         **********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceLightRGB(this, accessory)
        /** */
      } else if (platformConsts.models.lightCCT.includes(device.model)) {
        /**
         *********
         LIGHTS (CCT)
         **********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceLightCCT(this, accessory)
        /** */
      } else if (platformConsts.models.garage.includes(device.model)) {
        /**
         *********
         GARAGE DOORS
         **********
         */
        if (device.model === 'MSG200') {
          // If a main accessory exists from before then remove it so re-added as hidden
          if (this.devicesInHB.has(hbUUID)) {
            this.removeAccessory(this.devicesInHB.get(hbUUID))
          }

          // First, set up the main, hidden, accessory that will process the control and updates
          accessory = this.addAccessory(device, true)
          accessory.context = {
            ...accessory.context,
            ...context,
            hidden: true,
          }
          this.applyAccessoryLogging(accessory)
          accessory.control = new deviceTypes.deviceGarageMain(this, accessory)

          // Loop through the channels
          device.channels.forEach((channel, index) => {
            // Skip the channel 0 entry
            if (index === 0) {
              return
            }
            const subdeviceObj = { ...device }
            const extraContext = {}

            // Generate the Homebridge UUID from the device uuid and channel index
            const uuidSub = device.uuid + index
            subdeviceObj.hbDeviceId = uuidSub
            const hbUUIDSub = this.api.hap.uuid.generate(uuidSub)

            // Supply a device name for the channel accessories
            if (index > 0) {
              subdeviceObj.devName = channel.devName || `${device.devName} SW${index}`
            }

            // Check if the user has chosen to hide any channels for this device
            if (this.hideChannels.includes(device.uuid + index)) {
              // The user has hidden this channel so if it exists then remove it
              if (this.devicesInHB.has(hbUUIDSub)) {
                this.removeAccessory(this.devicesInHB.get(hbUUIDSub))
              }
              return
            }

            // The user has not hidden this channel
            const subAcc = this.takeAccessory(hbUUIDSub) || this.addAccessory(subdeviceObj)

            // Add the context information to the accessory
            extraContext.channel = index
            subAcc.context = {
              ...subAcc.context,
              ...context,
              ...extraContext,
            }
            this.applyAccessoryLogging(subAcc)

            // Create the device type instance for this accessory
            subAcc.control = new deviceTypes.deviceGarageSub(this, subAcc, accessory)

            // Update any changes to the accessory to the platform
            this.saveAccessoryUpdate(subAcc)
          })
        } else {
          accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
          accessory.context = {
            ...accessory.context,
            ...context,
          }
          this.applyAccessoryLogging(accessory)
          accessory.control = new deviceTypes.deviceGarageSingle(this, accessory)
        }
        /** */
      } else if (platformConsts.models.roller.includes(device.model)) {
        /**
         ***********
         ROLLING MOTORS
         ************
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = ['6.0.0', '7.0.0', '8.0.0', '9.0.0'].includes(device.hdwareVersion)
          ? new deviceTypes.deviceRollerLocation(this, accessory)
          : new deviceTypes.deviceRoller(this, accessory)
        /** */
      } else if (platformConsts.models.purifier.includes(device.model)) {
        /**
         ******
         PURIFIERS
         *******
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.devicePurifier(this, accessory)
        /** */
      } else if (platformConsts.models.fan.includes(device.model)) {
        /**
         FANS
         *
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceFan(this, accessory)
        /** */
      } else if (platformConsts.models.diffuser.includes(device.model)) {
        /**
         ******
         DIFFUSERS
         *******
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceDiffuser(this, accessory)
        /** */
      } else if (platformConsts.models.humidifier.includes(device.model)) {
        /**
         ********
         HUMIDIFIERS
         *********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceHumidifier(this, accessory)
        /** */
      } else if (platformConsts.models.baby.includes(device.model)) {
        /**
         **********
         BABY MONITORS
         ***********
         */
        accessory = this.addExternalAccessory(device, 26)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)

        // Create a second accessory for the baby light
        const deviceLightHBID = `${device.uuid}_light`
        const deviceLightHBUUID = this.api.hap.uuid.generate(deviceLightHBID)
        const deviceLight = {
          ...device,
          hbDeviceId: deviceLightHBID,
        }
        const accessoryLight = this.takeAccessory(deviceLightHBUUID) || this.addAccessory(deviceLight)
        accessoryLight.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessoryLight)

        // Update any changes to the accessory to the platform
        this.saveAccessoryUpdate(accessoryLight)

        // Set up the main accessory for the baby monitor
        accessory.control = new deviceTypes.deviceBaby(this, accessory, accessoryLight)
        /** */
      } else if (platformConsts.models.thermostatMts300.includes(device.model)) {
        /**
         ********
         THERMOSTATS (MTS300)
         *********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceThermostatMts300(this, accessory)
        /** */
      } else if (platformConsts.models.thermostatMts960.includes(device.model)) {
        /**
         ********
         THERMOSTATS (MTS960)
         *********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceThermostatMts960(this, accessory)
        /** */
      } else if (platformConsts.models.thermostatMts215.includes(device.model)) {
        /**
         ********
         THERMOSTATS (MTS215/MTS215B)
         *********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceThermostatMts215(this, accessory)
        /** */
      } else if (platformConsts.models.thermostat.includes(device.model)) {
        /**
         ********
         THERMOSTATS
         *********
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceThermostat(this, accessory)
        /** */
      } else if (platformConsts.models.hubMain.includes(device.model)) {
        /**
         ********
         SENSOR HUBS
         *********
         */
        // At the moment, cloud connection is necessary to get a subdevice list
        if (!this.cloudClient) {
          throw new Error(platformLang.sensorNoCloud)
        }

        // Obtain array of any subdevices to ignore
        const subdevicesToIgnore = []
        if (context.options.ignoreSubdevices) {
          context.options.ignoreSubdevices
            .split(',')
            .forEach(subdeviceId => subdevicesToIgnore.push(subdeviceId.trim()))
        }
        context.ignoreSubdevices = subdevicesToIgnore

        // First, set up the main, hidden, accessory that will process the incoming updates
        accessory = this.addAccessory(device, true)
        accessory.context = {
          ...accessory.context,
          ...context,
          hidden: true,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceHubMain(this, accessory)

        // Then request and initialise a list of subdevices
        const subdevices = await this.cloudClient.getSubDevices(device)
        if (!Array.isArray(subdevices)) {
          throw new TypeError(platformLang.sensorNoSubs)
        }

        // Initialise subdevices into HB
        subdevices.forEach((subdevice) => {
          try {
            // Create an object to mimic the addAccessory data
            const subdeviceObj = { ...device }
            const uuidSub = device.uuid + subdevice.subDeviceId
            const hbUUIDSub = this.api.hap.uuid.generate(uuidSub)

            // Check if it's ignored device
            if (subdevicesToIgnore.includes(subdevice.subDeviceId)) {
              // Is ignored, remove if exists
              if (this.devicesInHB.has(hbUUIDSub)) {
                this.removeAccessory(this.devicesInHB.get(hbUUIDSub))
              }
              return
            }

            // Not ignored, so continue initialising
            subdeviceObj.devName = subdevice.subDeviceName || subdevice.subDeviceId
            subdeviceObj.hbDeviceId = uuidSub
            subdeviceObj.model = subdevice.subDeviceType.toUpperCase().replace(/-+/g, '')

            // Check the subdevice model is supported
            if (!platformConsts.models.hubSub.includes(subdeviceObj.model)) {
              // Not supported, so show a log message with helpful info for a GitHub issue
              this.log.warn(
                '[%s] %s:\n%s',
                subdeviceObj.devName,
                platformLang.notSupp,
                toLogText(subdeviceObj),
              )
              return
            }

            // Obtain or add this subdevice to Homebridge
            const subAcc = this.takeAccessory(hbUUIDSub) || this.addAccessory(subdeviceObj)

            // Add helpful context info to the accessory object
            subAcc.context = {
              ...subAcc.context,
              ...context,
              subSerialNumber: subdevice.subDeviceId,
            }
            this.applyAccessoryLogging(subAcc)

            // Create the device type instance for this accessory
            switch (subdeviceObj.model) {
              // MA151 pairs with the MSH450 hub. It is grouped with the GS559A
              // because both are smoke alarms. The GS559A reports its alarm as
              // `smokeAlarm.status` through the hub. The MA151 is expected to do
              // the same, but no real MA151 payload has been seen yet (#803).
              case 'GS559A':
              case 'MA151':
                subAcc.control = new deviceTypes.deviceHubSmoke(this, subAcc)
                break
              // MS130/MS130H are temperature + humidity sensors like the MS100,
              // so they share its handler. They were already declared supported
              // but had no case here, which meant the accessory was added and
              // then silently dropped by `default` below - leaving an empty
              // accessory and no explanation.
              case 'MS100':
              case 'MS100F':
              case 'MS100FH':
              case 'MS130':
              case 'MS130H':
                subAcc.control = new deviceTypes.deviceHubSensor(this, subAcc)
                break
              case 'MS200':
                subAcc.control = new deviceTypes.deviceHubContact(this, subAcc)
                break
              // MS405 reports a leak the same way as the MS400
              case 'MS400':
              case 'MS405':
                subAcc.control = new deviceTypes.deviceHubLeak(this, subAcc)
                break
              case 'MST100':
              case 'MST200':
                subAcc.control = new deviceTypes.deviceHubSprinkler(this, subAcc, accessory)
                break
              case 'MTS100':
              case 'MTS100V3':
              case 'MTS150':
              case 'MTS150P':
                subAcc.control = new deviceTypes.deviceHubValve(this, subAcc, accessory)
                break
              default:
                // Reached when a model is listed as supported but has no case
                // above. The accessory has already been added at this point, so
                // returning quietly leaves an empty one behind with nothing to
                // explain it — which is exactly how the MS130 gap went unnoticed.
                this.log.warn(
                  '[%s] %s:\n%s',
                  subdeviceObj.devName,
                  platformLang.notSupp,
                  toLogText(subdeviceObj),
                )
                return
            }

            // Update any changes to the accessory to the platform
            this.saveAccessoryUpdate(subAcc)

            // Log the subdevice id so a user can use it to ignore device if wanted
            this.log(
              '[%s] [%s] %s [%s].',
              device.devName,
              subdeviceObj.devName,
              platformLang.devSubInit,
              subdevice.subDeviceId,
            )
          } catch (err) {
            this.log.warn('[%s] %s %s.', subdevice.subDeviceName, platformLang.devNotAdd, parseError(err))
          }
        })
        /** */
      } else if (platformConsts.models.sensorPresence.includes(device.model)) {
        /**
         *****************
         SENSOR (PRESENCE)
         *****************
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceSensorPresence(this, accessory)
        /** */
      } else if (platformConsts.models.energyMonitor.includes(device.model)) {
        /**
         **************
         ENERGY MONITOR
         **************
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
          // The names the owner gave each channel in the Meross app, by channel number
          channelNames: device.channels.map(channel => channel?.devName),
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceEnergyMonitor(this, accessory)
        /** */
      } else if (platformConsts.models.template.includes(device.model)) {
        /**
         ****************
         WORK IN PROGRESS
         ****************
         */
        accessory = this.takeAccessory(hbUUID) || this.addAccessory(device)
        accessory.context = {
          ...accessory.context,
          ...context,
        }
        this.applyAccessoryLogging(accessory)
        accessory.control = new deviceTypes.deviceTemplate(this, accessory)
        /** */
      } else {
        /**
         *************
         UNSUPPORTED YET
         *************
         */
        this.log.warn('[%s] %s:\n%s', device.devName, platformLang.notSupp, toLogText(device))
        return
        /** */
      }

      // Log the device initialisation
      accessory.log(`${platformLang.devInit} [${device.uuid}]`)

      // Extra debug logging when set, show the device JSON info
      accessory.logDebug(`${platformLang.jsonInfo}: ${toLogText(device)}`)

      // Update any changes to the accessory to the platform
      this.saveAccessoryUpdate(accessory)
    } catch (err) {
      // Catch any errors during device initialisation
      const eText = parseError(err, [
        platformLang.accNotFound,
        platformLang.sensorNoCloud,
        platformLang.sensorNoSubs,
      ])
      this.log.warn('[%s] %s %s.', device.devName, platformLang.devNotInit, eText)
    }
  }

  addAccessory(device, hidden = false) {
    // Add an accessory to Homebridge
    try {
      const accessory = new this.api.platformAccessory(
        device.devName,
        this.api.hap.uuid.generate(device.hbDeviceId),
      )

      // If it isn't a hidden device then set the accessory characteristics
      if (!hidden) {
        accessory
          .getService(this.api.hap.Service.AccessoryInformation)
          .setCharacteristic(this.api.hap.Characteristic.Name, device.devName)
          .setCharacteristic(this.api.hap.Characteristic.ConfiguredName, device.devName)
          .setCharacteristic(this.api.hap.Characteristic.SerialNumber, device.uuid)
          .setCharacteristic(this.api.hap.Characteristic.Manufacturer, platformLang.brand)
          .setCharacteristic(this.api.hap.Characteristic.Model, device.model)
          .setCharacteristic(
            this.api.hap.Characteristic.FirmwareRevision,
            device.firmware || plugin.version,
          )
          .setCharacteristic(this.api.hap.Characteristic.Identify, true)

        // Register the accessory if it hasn't been hidden by the user
        this.api.registerPlatformAccessories(plugin.name, plugin.alias, [accessory])
        this.log('[%s] %s.', device.devName, platformLang.devAdd)
      }

      // Configure for good practice
      this.devicesInHB.set(accessory.UUID, accessory)

      // Return the new accessory
      return accessory
    } catch (err) {
      // Catch any errors during add
      this.log.warn('[%s] %s %s.', device.devName, platformLang.devNotAdd, parseError(err))
      return false
    }
  }

  addExternalAccessory(device, category) {
    try {
      // Add the new accessory to Homebridge
      const accessory = new this.api.platformAccessory(
        device.devName,
        this.api.hap.uuid.generate(device.hbDeviceId),
        category,
      )

      // Set the accessory characteristics
      accessory
        .getService(this.api.hap.Service.AccessoryInformation)
        .setCharacteristic(this.api.hap.Characteristic.Name, device.devName)
        .setCharacteristic(this.api.hap.Characteristic.ConfiguredName, device.devName)
        .setCharacteristic(this.api.hap.Characteristic.SerialNumber, device.uuid)
        .setCharacteristic(this.api.hap.Characteristic.Manufacturer, platformLang.brand)
        .setCharacteristic(this.api.hap.Characteristic.Model, device.model)
        .setCharacteristic(
          this.api.hap.Characteristic.FirmwareRevision,
          device.firmware || plugin.version,
        )
        .setCharacteristic(this.api.hap.Characteristic.Identify, true)

      // Mark the accessory as external so it is never passed to
      // updatePlatformAccessories, since Homebridge 2 adds any accessory passed
      // there to its cached list, and an external accessory has no associated
      // platform so every cache save then fails to serialize it (#792)
      accessory.context.isExternal = true

      // Register the accessory
      this.api.publishExternalAccessories(plugin.name, [accessory])
      this.log('[%s] %s.', device.devName, platformLang.devAdd)

      // Return the new accessory
      this.devicesInHB.set(accessory.UUID, accessory)
      return accessory
    } catch (err) {
      // Catch any errors during add
      this.log.warn('[%s] %s %s.', device.devName, platformLang.devNotAdd, parseError(err))
      return false
    }
  }

  configureAccessory(accessory) {
    // Set the correct firmware version if we can
    if (this.api && accessory.context.firmware) {
      accessory
        .getService(this.api.hap.Service.AccessoryInformation)
        .updateCharacteristic(
          this.api.hap.Characteristic.FirmwareRevision,
          accessory.context.firmware,
        )
    }

    // Watts were once a whole number, so HomeKit rounded 5.49 W down to 5 W. A
    // restored accessory keeps the props it was cached with, so update them here
    if (this.api) {
      accessory.services.forEach((service) => {
        service.characteristics
          .filter(characteristic => characteristic.UUID === currentConsumptionUUID)
          .forEach(characteristic => characteristic.setProps({
            format: this.api.hap.Formats.FLOAT,
            minStep: 0.01,
          }))
      })
    }

    // Until its device is set up, which can take long when Meross cannot be reached
    if (this.api) {
      showNoResponse(this.api.hap, accessory)
      this.waitingAccessories.add(accessory)
    }

    // Add the configured accessory to our global map
    this.devicesInHB.set(accessory.UUID, accessory)
  }

  /** The accessory for a device that is set up now, if Homebridge has one. */
  takeAccessory(uuid) {
    const accessory = this.devicesInHB.get(uuid)
    if (this.waitingAccessories.delete(accessory)) {
      endNoResponse(this.api.hap, accessory)
    }
    return accessory
  }

  updateAccessory(accessory) {
    if (!accessory.context.hidden && !accessory.context.isExternal) {
      this.api.updatePlatformAccessories([accessory])
    }
    // Going online or offline is a status change, so it follows the device logging
    // setting like the others, and can still be seen in debug (#842)
    if (this.config.disableDeviceLogging) {
      accessory.logDebug(accessory.context.isOnline
        ? platformLang.repOnline
        : platformLang.repOffline)
    } else if (accessory.context.isOnline) {
      accessory.log(platformLang.repOnline)
    } else {
      accessory.logWarn(platformLang.repOffline)
    }
  }

  saveAccessoryUpdate(accessory) {
    if (!accessory.context.hidden && !accessory.context.isExternal) {
      this.api.updatePlatformAccessories([accessory])
    }
    this.devicesInHB.set(accessory.UUID, accessory)
  }

  removeAccessory(accessory) {
    try {
      // Remove an accessory from Homebridge
      if (!accessory.context.hidden) {
        this.api.unregisterPlatformAccessories(plugin.name, plugin.alias, [accessory])
      }
      this.devicesInHB.delete(accessory.UUID)
      this.log('[%s] %s.', accessory.displayName, platformLang.devRemove)
    } catch (err) {
      // Catch any errors during remove
      this.log.warn('[%s] %s %s.', accessory.displayName, platformLang.devNotRemove, parseError(err))
    }
  }

  async sendUpdate(accessory, toSend) {
    // Variable res is the response from either the cloud mqtt update or local http request
    let res
    const startedAt = Date.now()

    // Generate the method variable determined from an empty payload or not
    toSend.method = toSend.method || (Object.keys(toSend.payload).length === 0
      ? 'GET'
      : 'SET')

    // Always try local control first, even for cloud devices
    try {
      // Check the user has this mode turned on
      if (accessory.context.connection === 'cloud') {
        throw new Error(platformLang.noHybridMode)
      }

      // Check we have the user key
      if (!accessory.context.userkey) {
        throw new Error(platformLang.noUserKey)
      }

      // Certain models aren't supported for local control
      if (platformConsts.noLocalControl.includes(accessory.context.model)) {
        throw new Error(platformLang.notSuppLocal)
      }

      // Obtain the host, either manually configured or from Meross polling data
      const host = parseDeviceHost(accessory.context.deviceUrl)
        || parseDeviceHost(accessory.context.ipAddress)

      // Check the host exists
      if (!host) {
        throw new Error(platformLang.noIP)
      }

      const requestUrl = `http://${host}/config`

      // Generate the timestamp, messageId and sign from the userkey
      const timestamp = Math.floor(Date.now() / 1000)
      const messageId = generateRandomString(32)
      const sign = createHash('md5')
        .update(messageId + accessory.context.userkey + timestamp)
        .digest('hex')

      // Generate the payload to send
      const data = {
        header: {
          from: requestUrl,
          messageId,
          method: toSend.method,
          namespace: toSend.namespace,
          payloadVersion: 1,
          sign,
          timestamp,
          triggerSrc: 'iOSLocal',
          uuid: accessory.context.serialNumber,
        },
        payload: toSend.payload || {},
      }

      // Log the update if user enabled
      accessory.logDebug(`${platformLang.sendUpdate}: ${JSON.stringify(data)}`)

      // Send the request to the device
      res = await axios({
        url: requestUrl,
        method: 'post',
        headers: { 'content-type': 'application/json' },
        data,
        responseType: 'json',
        timeout: toSend.method === 'GET' || accessory.context.connection === 'local'
          ? 9000
          : 4000,
        maxRedirects: 0,
        insecureHTTPParser: true,
      })

      // Check the response properties based on whether it is a control or request update
      switch (toSend.method) {
        case 'SET': {
          // Check the response
          if (!res.data || !res.data.header || res.data.header.method === 'ERROR') {
            throw new Error(`${platformLang.reqFail} - ${JSON.stringify(res.data.payload.error)}`)
          }
          break
        }
        default: { // GET
          // Validate the response, checking for payload property
          if (!res.data || !res.data.payload) {
            throw new Error(platformLang.invalidResponse)
          }

          // Check we are sending the command to the correct device
          if (
            res.data.header.from
            !== `/appliance/${accessory.context.serialNumber}/publish`
          ) {
            throw new Error(platformLang.wrongDevice)
          }
          break
        }
      }
    } catch (err) {
      if (accessory.context.connection === 'local') {
        // An error occurred and cloud mode is disabled so report the error back
        throw err
      } else {
        // An error occurred, so we can try sending the request via the cloud
        const eText = parseError(err, [
          platformLang.noHybridMode,
          platformLang.notSuppLocal,
          platformLang.noUserKey,
          platformLang.noIP,
          platformLang.wrongDevice,
        ])
        accessory.logDebug(`${platformLang.revertToCloud} ${eText}`)

        // Send the update via cloud mqtt
        // The device's queue reports a failure after ten seconds, and the local
        // try has used some of that. Nothing may be sent once that is reported
        const timeLeft = platformConsts.commandTimeout - (Date.now() - startedAt)
        res = await accessory.mqtt.sendUpdate(accessory, toSend, timeLeft)
      }
    }

    // Return the response
    return res
  }
}
