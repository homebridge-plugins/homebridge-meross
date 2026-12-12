import PQueue from 'p-queue'

import mqttClient from '../connection/mqtt.js'
import {
  hk2mrCT,
  hk2mrRGB,
  hs2rgb,
  mr2hkCT,
  mr2hkRGB,
  rgb2hs,
} from '../utils/colour.js'
import platformConsts from '../utils/constants.js'
import {
  generateRandomString,
  hasProperty,
  isTimeoutError,
  parseError,
  sleep,
} from '../utils/functions.js'
import platformLang from '../utils/lang-en.js'

// How long a brightness HomeKit asked for counts as on its way to the light
const BRIGHT_PENDING_MS = 3000

export default class {
  constructor(platform, accessory) {
    // Set up variables from the platform
    this.hapChar = platform.api.hap.Characteristic
    this.hapErr = platform.api.hap.HapStatusError
    this.hapServ = platform.api.hap.Service
    this.platform = platform

    // Set up variables from the accessory
    this.accessory = accessory
    this.alShift = this.accessory.context.options.adaptiveLightingShift
      || platformConsts.defaultValues.adaptiveLightingShift
    this.brightnessStep = this.accessory.context.options.brightnessStep || platformConsts.defaultValues.brightnessStep
    this.brightnessStep = Math.min(this.brightnessStep, 100)
    this.cacheMode = 'rgb'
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

    // Add the lightbulb service if it doesn't already exist
    this.service = this.accessory.getService(this.hapServ.Lightbulb)
      || this.accessory.addService(this.hapServ.Lightbulb)

    // Adaptive lighting has just been switched off, so take away the three
    // characteristics that make Home offer it. Only these need to go: the whole
    // Lightbulb service used to be thrown away and rebuilt here, which does hide
    // the icon but presents Home with what looks like a different light, and an
    // owner can lose that light's room and its automations as a result.
    if (this.alShift === -1 && this.accessory.context.adaptiveLighting) {
      [
        'SupportedCharacteristicValueTransitionConfiguration',
        'CharacteristicValueTransitionControl',
        'CharacteristicValueActiveTransitionCount',
      ].forEach((charName) => {
        const char = this.hapChar[charName]
        if (char && this.service.testCharacteristic(char)) {
          this.service.removeCharacteristic(this.service.getCharacteristic(char))
        }
      })
      this.accessory.context.adaptiveLighting = false
    }

    // Add the set handler to the lightbulb on/off characteristic
    this.service
      .getCharacteristic(this.hapChar.On)
      .onSet(async value => this.internalStateUpdate(value))
    this.cacheState = this.service.getCharacteristic(this.hapChar.On).value

    // Add the set handler to the lightbulb brightness characteristic
    this.service
      .getCharacteristic(this.hapChar.Brightness)
      .setProps({ minStep: this.brightnessStep })
      .onSet(async (value) => {
        // Remember what HomeKit asked for straight away, before the update waits
        // its turn: a report the light sends about an earlier command, and a
        // colour command adaptive lighting sends meanwhile, must not undo it
        if (value > 0) {
          this.pendingBright = value
          this.pendingBrightAt = Date.now()
        }
        await this.internalBrightnessUpdate(value)
      })
    this.cacheBright = this.service.getCharacteristic(this.hapChar.Brightness).value

    // Add the set handler to the lightbulb hue characteristic
    this.service
      .getCharacteristic(this.hapChar.Hue)
      .onSet(async (value) => {
        this.pendingHue = value
        await this.internalColourUpdate()
      })
    // Saturation needs a handler of its own. HomeKit writes hue and saturation
    // separately, so with only hue listened for, dragging saturation alone -
    // the same colour made paler or richer - reached nothing at all. Both
    // handlers share one update, and the debounce inside it collapses a
    // hue-and-saturation pair into a single command.
    //
    // The pending values remember exactly what HomeKit sent. HAP-NodeJS runs
    // both handlers at once and only stores a characteristic's new value after
    // its handler has finished, so reading the other characteristic's value
    // here gave the PREVIOUS colour, and a scene sent the new colour followed
    // by the old one (#831)
    this.service
      .getCharacteristic(this.hapChar.Saturation)
      .onSet(async (value) => {
        this.pendingSat = value
        await this.internalColourUpdate()
      })
    this.cacheHue = this.service.getCharacteristic(this.hapChar.Hue).value
    this.cacheSat = this.service.getCharacteristic(this.hapChar.Saturation).value
    this.pendingHue = this.cacheHue
    this.pendingSat = this.cacheSat

    // Add the set handler to the lightbulb colour temperature characteristic
    this.service
      .getCharacteristic(this.hapChar.ColorTemperature)
      .onSet(async value => this.internalCTUpdate(value))

    // The colour temperature last sent to or reported by the light, kept in the
    // accessory context so it survives a restart. HomeKit's own saved value is
    // no good for this: adaptive lighting keeps moving it while the light is
    // off, but nothing is sent to a light that is off. Started from that, the
    // light's first report after a restart looked like a change made outside
    // HomeKit, and switched adaptive lighting off. HomeKit's value is only read
    // for an accessory from before the context was kept
    this.cacheMired = this.accessory.context.cacheMired
      ?? this.service.getCharacteristic(this.hapChar.ColorTemperature).value

    // Create the queue used for sending device requests. This comes before the
    // adaptive lighting controller, which can set the colour temperature as soon
    // as it is configured, before the rest of this constructor has run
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

    // Set up the adaptive lighting controller if not disabled by user
    if (this.alShift !== -1) {
      this.alController = new platform.api.hap.AdaptiveLightingController(this.service, {
        customTemperatureAdjustment: this.alShift,
      })
      this.accessory.configureController(this.alController)
      this.accessory.context.adaptiveLighting = true
    }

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

    // Output the customised options to the log
    const opts = JSON.stringify({
      adaptiveLightingShift: this.alShift,
      brightnessStep: this.brightnessStep,
      connection: this.accessory.context.connection,
    })
    platform.log('[%s] %s %s.', this.name, platformLang.devInitOpts, opts)

    /*
      CAPACITIES
      1 - rgb to rgb
      2 - cct to cct
      4 - brightness
      5 - cct to rgb
      6 - rgb to cct
    */
  }

  async internalStateUpdate(value) {
    try {
      // Sliding up from off sends a brightness along with switching on. Let the
      // brightness go first, or the light comes on at its old brightness, then
      // shows the slider's first value and only then the one it was left at
      if (value && !this.cacheState) {
        await sleep(20)
        const giveUpAt = Date.now() + BRIGHT_PENDING_MS
        while (this.isBrightPending() && this.cacheBright !== this.pendingBright && Date.now() < giveUpAt) {
          await sleep(50)
        }
      }

      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // Don't continue if the state is the same as before
        if (value === this.cacheState) {
          return
        }

        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Generate the payload and namespace
        const namespace = 'Appliance.Control.ToggleX'
        const payload = {
          togglex: {
            onoff: value ? 1 : 0,
            channel: 0,
          },
        }

        // Use the platform function to send the update to the device
        await this.platform.sendUpdate(this.accessory, {
          namespace,
          payload,
        })

        // Update the cache and log the update has been successful
        this.cacheState = value
        this.accessory.log(`${platformLang.curState} [${value ? 'on' : 'off'}]`)
      })
    } catch (err) {
      // Catch any errors whilst updating the device
      const eText = isTimeoutError(err)
        ? platformLang.timeout
        : parseError(err)
      this.accessory.logWarn(`${platformLang.sendFailed} ${eText}`)
      setTimeout(() => {
        this.service.updateCharacteristic(this.hapChar.On, this.cacheState)
      }, 2000)
      throw new this.hapErr(-70402)
    }
  }

  async internalBrightnessUpdate(value) {
    // Dragging the slider to 0 makes HomeKit switch the light off as well. The
    // light takes a luminance of 0 as a request to come back on, so it lit up
    // again after the off command: the off command alone does the job
    if (value === 0) {
      // Cancel a brightness still waiting to be sent, such as the 1% passed on
      // the way down, which would otherwise switch the light back on after the
      // off command
      this.updateKeyBright = generateRandomString(5)
      this.pendingBright = undefined
      return
    }
    try {
      // Avoid multiple changes in short space of time. This waits outside the
      // queue, as the colour update does: inside it, each change from a dragged
      // slider waited for the one before to be sent and then found itself the
      // latest, so every step was sent and the light stuttered through them
      const updateKey = generateRandomString(5)
      this.updateKeyBright = updateKey
      await sleep(300)
      if (updateKey !== this.updateKeyBright) {
        return
      }

      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // Don't continue if the state is the same as before
        if (this.cacheBright === value) {
          return
        }

        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Generate the payload to send for the correct device model
        const payload = {
          light: {
            luminance: value,
            capacity: 4,
            channel: 0,
          },
        }

        // Generate the namespace
        const namespace = 'Appliance.Control.Light'

        // Use the platform function to send the update to the device
        await this.platform.sendUpdate(this.accessory, {
          namespace,
          payload,
        })

        // Update the cache and log the update has been successful
        this.cacheBright = value
        this.accessory.log(`${platformLang.curBright} [${value}%]`)
      })
    } catch (err) {
      const eText = parseError(err)
      this.accessory.logWarn(`${platformLang.sendFailed} ${eText}`)
      setTimeout(() => {
        this.service.updateCharacteristic(this.hapChar.Brightness, this.cacheBright)
      }, 2000)
      throw new this.hapErr(-70402)
    }
  }

  async internalColourUpdate() {
    try {
      // Avoid multiple changes in short space of time. This waits outside the
      // queue: inside it, a second change could not start its wait until the
      // first had been sent, so the two were never collapsed into one
      const updateKey = generateRandomString(5)
      this.updateKeyColour = updateKey
      await sleep(300)
      if (updateKey !== this.updateKeyColour) {
        return
      }

      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Convert to RGB, from what HomeKit sent rather than the characteristics,
        // which still hold the previous colour until the handlers finish
        const value = this.pendingHue
        const saturation = this.pendingSat
        const [r, g, b] = hs2rgb(value, saturation)

        // Generate the payload to send
        const payload = {
          light: {
            rgb: hk2mrRGB(r, g, b),
            capacity: this.cacheMode === 'rgb'
              ? 1
              : 5,
            luminance: this.targetBright(),
            channel: 0,
          },
        }

        // Generate the namespace
        const namespace = 'Appliance.Control.Light'

        // Use the platform function to send the update to the device
        await this.platform.sendUpdate(this.accessory, {
          namespace,
          payload,
        })

        // Updating the cct to the lowest value mimics native adaptive lighting
        this.service.updateCharacteristic(this.hapChar.ColorTemperature, 140)

        // Update the cache and log the update has been successful
        this.cacheHue = value
        this.cacheSat = saturation
        this.cacheMired = 0
        this.accessory.context.cacheMired = 0
        this.cacheMode = 'rgb'
        this.accessory.log(`${platformLang.curLightColour} [${this.cacheHue}, ${this.cacheSat}] / [${r}, ${g}, ${b}]`)
      })
    } catch (err) {
      const eText = parseError(err)
      this.accessory.logWarn(`${platformLang.sendFailed} ${eText}`)
      this.pendingHue = this.cacheHue
      this.pendingSat = this.cacheSat
      setTimeout(() => {
        this.service.updateCharacteristic(this.hapChar.Hue, this.cacheHue)
        this.service.updateCharacteristic(this.hapChar.Saturation, this.cacheSat)
      }, 2000)
      throw new this.hapErr(-70402)
    }
  }

  async internalCTUpdate(value) {
    try {
      // Avoid multiple changes in short space of time. This waits outside the
      // queue, as the colour update does: inside it, each change from a dragged
      // slider waited for the one before to be sent and then found itself the
      // latest, so every step was sent and the light stuttered through them
      const updateKey = generateRandomString(5)
      this.updateKeyCT = updateKey
      await sleep(300)
      if (updateKey !== this.updateKeyCT) {
        return
      }

      // Add the request to the queue so updates are sent apart
      await this.queue.add(async () => {
        // Flag for update is called by Adaptive Lighting
        const isAdaptiveLighting = this.alController && this.alController.isAdaptiveLightingActive()

        // Don't continue with AL update if OFF or mired is same as before
        if (isAdaptiveLighting) {
          if (!this.cacheState || this.cacheMired === value) {
            return
          }
        }

        // This flag stops the plugin from requesting updates while pending on others
        this.updateInProgress = true

        // Generate the payload to send
        const payload = {
          light: {
            temperature: hk2mrCT(value),
            capacity: this.cacheMode === 'cct'
              ? 2
              : 6,
            luminance: this.targetBright(),
            channel: 0,
          },
        }

        // Generate the namespace
        const namespace = 'Appliance.Control.Light'

        // Use the platform function to send the update to the device
        // Noted before sending, as a report can arrive while the send is in flight
        this.ctSentAt = Date.now()
        this.ctSentMired = value

        await this.platform.sendUpdate(this.accessory, {
          namespace,
          payload,
        })

        // Updating the hue/sat to the corresponding values mimics native adaptive lighting
        const hs = this.platform.api.hap.ColorUtils.colorTemperatureToHueAndSaturation(value)
        this.service.updateCharacteristic(this.hapChar.Hue, hs.hue)
        this.service.updateCharacteristic(this.hapChar.Saturation, hs.saturation)
        this.pendingHue = hs.hue
        this.pendingSat = hs.saturation

        // Update the cache and log the update has been successful
        this.cacheMired = value
        this.accessory.context.cacheMired = value
        this.cacheMode = 'cct'
        this.cacheHue = 0
        this.cacheSat = 0

        const kelvin = Math.round(1000000 / this.cacheMired)
        const al = isAdaptiveLighting
          ? ` ${platformLang.viaAL}`
          : ''
        this.accessory.log(`${platformLang.curLightTemp} [${this.cacheMired} / ${kelvin}]${al}`)
      })
    } catch (err) {
      const eText = parseError(err)
      this.accessory.logWarn(`${platformLang.sendFailed} ${eText}`)
      setTimeout(() => {
        this.service.updateCharacteristic(this.hapChar.ColorTemperature, this.cacheMired)
      }, 2000)
      throw new this.hapErr(-70402)
    }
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
          if (data.all.digest) {
            this.applyUpdate(data.all.digest)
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
            this.platform.updateAccessory(this.accessory)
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

  receiveUpdate(params) {
    try {
      // Log the received data
      this.accessory.logDebug(`${platformLang.incMQTT}: ${JSON.stringify(params)}`)

      // Validate the response, checking for payload property
      if (!params.payload) {
        throw new Error('invalid response received')
      }
      const data = params.payload
      if (data.togglex || data.light) {
        this.applyUpdate(data)
      }
    } catch (err) {
      this.accessory.logWarn(`${platformLang.refFailed} ${parseError(err)}`)
    }
  }

  /**
   * The brightness the light should have: what HomeKit asked for in the last
   * few seconds, if that has not been confirmed yet, or else the last known.
   */
  targetBright() {
    return this.isBrightPending()
      ? this.pendingBright
      : this.cacheBright
  }

  /** Whether HomeKit asked for a brightness recently enough that it may still be on its way. */
  isBrightPending() {
    return this.pendingBright !== undefined
      && Date.now() - this.pendingBrightAt < BRIGHT_PENDING_MS
  }

  applyUpdate(data) {
    if (data.togglex && data.togglex[0] && hasProperty(data.togglex[0], 'onoff')) {
      // newState is given as 0 or 1 -> convert to bool for HomeKit
      const newState = data.togglex[0].onoff === 1

      // Check against the cache and update HomeKit and the cache if needed
      if (this.cacheState !== newState) {
        this.service.updateCharacteristic(this.hapChar.On, newState)
        this.cacheState = newState

        this.accessory.log(`${platformLang.curState} [${this.cacheState ? 'on' : 'off'}]`)
      }
    }
    if (data.light) {
      if (hasProperty(data.light, 'luminance')) {
        const newBright = data.light.luminance

        // Check against the cache and update HomeKit and the cache if needed
        // A different brightness while a HomeKit change is on its way is the
        // light reporting on an earlier command, and would pull the slider back
        // The light confirming what HomeKit asked for ends the wait, so a change
        // made in the Meross app straight afterwards is still shown
        if (this.isBrightPending() && newBright === this.pendingBright) {
          this.pendingBright = undefined
        }
        if (this.cacheBright !== newBright && !(this.isBrightPending() && newBright !== this.pendingBright)) {
          this.service.updateCharacteristic(this.hapChar.Brightness, newBright)
          this.cacheBright = newBright
          this.accessory.log(`${platformLang.curBright} [${this.cacheBright}%]`)
        }
      }
      if (hasProperty(data.light, 'rgb') && [1, 5].includes(data.light.capacity)) {
        const [r, g, b] = mr2hkRGB(data.light.rgb)
        const [newHue, newSat] = rgb2hs(r, g, b)
        this.cacheMode = 'rgb'
        this.cacheMired = 0
        this.accessory.context.cacheMired = 0

        // Check against the cache and update HomeKit and the cache if needed
        if (this.cacheHue !== newHue || this.cacheSat !== newSat) {
          this.service.updateCharacteristic(this.hapChar.Hue, newHue)
          this.service.updateCharacteristic(this.hapChar.Saturation, newSat)
          this.cacheHue = newHue
          this.cacheSat = newSat
          // Keep the colour HomeKit changes from in step with the light, so a
          // later change of saturation alone keeps the hue the light really has
          this.pendingHue = newHue
          this.pendingSat = newSat
          this.accessory.log(`${platformLang.curLightColour} [${this.cacheHue}, ${this.cacheSat}] / [${r}, ${g}, ${b}]`)

          // Somebody chose this colour outside HomeKit - in the Meross app, on
          // a remote, or at the wall. Homebridge catches changes made in the
          // Home app itself, but nothing else sees these, so adaptive lighting
          // would carry on and move the light off that colour within minutes.
          //
          // This used to sit outside the check above and fire on every report,
          // so a routine refresh that simply repeated the current colour back
          // switched adaptive lighting off seconds after it was switched on.
          if (this.alController?.isAdaptiveLightingActive?.()) {
            this.alController.disableAdaptiveLighting()
            this.accessory.log(platformLang.alDisabled)
          }
        }
      }
      if (
        hasProperty(data.light, 'temperature')
        && [2, 6].includes(data.light.capacity)
      ) {
        const hkTemp = mr2hkCT(data.light.temperature)
        this.cacheMode = 'cct'
        this.cacheHue = 0

        // A different temperature soon after one was sent is the light reporting
        // on an earlier command. Taken as a change made outside HomeKit, it also
        // switched adaptive lighting off when the light was switched on
        let ctJustSent = Date.now() - (this.ctSentAt ?? 0) < BRIGHT_PENDING_MS

        // The light confirming the temperature sent ends the wait, so a change
        // made outside HomeKit straight afterwards is still seen. The round
        // trip through the light's own scale can land a few mireds off
        // It can arrive before the send has finished and the cache holds the
        // new temperature, so the cache is brought up to date here too
        if (ctJustSent && Math.abs(hkTemp - this.ctSentMired) <= 10) {
          this.ctSentAt = 0
          ctJustSent = false
          this.cacheMired = this.ctSentMired
        }

        // Check against the cache and update HomeKit and the cache if needed
        if (this.cacheMired !== hkTemp && !ctJustSent) {
          const dif = Math.abs(this.cacheMired - hkTemp)
          this.service.updateCharacteristic(this.hapChar.ColorTemperature, hkTemp)
          this.cacheMired = hkTemp
          this.accessory.context.cacheMired = hkTemp
          const kelvin = Math.round(1000000 / this.cacheMired)
          this.accessory.log(`${platformLang.curLightTemp} [${this.cacheMired} / ${kelvin}]`)
          // A light repeating back the temperature adaptive lighting just set
          // can land a few mireds off through the conversion, and treating that
          // as the owner's doing would switch adaptive lighting off moments
          // after it was switched on. Further apart than that and somebody set
          // this temperature themselves, outside HomeKit - which nothing else
          // would notice, so adaptive lighting has to be stopped here.
          if (dif > 10 && this.alController?.isAdaptiveLightingActive?.()) {
            this.alController.disableAdaptiveLighting()
            this.accessory.log(platformLang.alDisabled)
          }
        }
      }
    }
  }
}
