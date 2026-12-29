/**
 * Real device payloads, taken from what owners pasted into closed issues.
 *
 * Invented fixtures agree with whatever the code already assumes, so they only
 * ever confirm the current reading of a device. These came off real hardware.
 *
 * Only the `payload` half of each MQTT message is kept. The `header` carries a
 * device id, a message id and a `sign` derived from the owner's device key, and
 * none of it changes how a payload is parsed - one reporter left a real device
 * id in theirs, which is reason enough not to keep any of them.
 *
 * Each entry names the issue it came from, so the device behind it can be
 * checked again later.
 */

export const payloads = {
  /**
   * Meross MTS960 plug-in thermostat, namespace Appliance.Control.Thermostat.ModeB.
   *
   * Issue #809 asked for it, but these two were recorded from a separate real
   * MTS960 (EU, hardware 4.0.0, firmware 4.2.6) - swap in the reporter's own
   * when they send one. Temperatures are hundredths of a degree. `onoff` is
   * 1 on and 2 off, `working` 1 heat and 2 cool, and `state` is the relay, 1
   * while it is powering the heater or cooler. A schedule (mode 2) carries its
   * current setpoint; a timer (mode 3) carries a target of 0.
   */
  mts960ScheduleHeating: {
    issue: 809,
    payload: {
      modeB: [
        {
          channel: 0,
          mode: 2,
          targetTemp: 1800,
          working: 1,
          currentTemp: 1723,
          state: 1,
          onoff: 1,
          sensorStatus: 1,
        },
      ],
    },
  },
  mts960TimerCoolingIdle: {
    issue: 809,
    payload: {
      modeB: [
        {
          mode: 3,
          targetTemp: 0,
          working: 2,
          currentTemp: 1936,
          state: 2,
          onoff: 1,
          sensorStatus: 1,
          channel: 0,
        },
      ],
    },
  },
  /**
   * Meross MTS200 wall thermostat, the thermostat part of Appliance.System.All.
   *
   * Issue #406. It is switched on (`onoff`), but does not heat (`state`), as the
   * room is warmer than the target. Temperatures are tenths of a degree.
   */
  mts200OnIdle: {
    issue: 406,
    payload: {
      mode: [
        {
          channel: 0,
          onoff: 1,
          mode: 4,
          state: 0,
          currentTemp: 235,
          heatTemp: 240,
          coolTemp: 180,
          ecoTemp: 120,
          manualTemp: 230,
          warning: 0,
          targetTemp: 230,
          min: 50,
          max: 350,
          lmTime: 1645286420,
        },
      ],
    },
  },
  /**
   * Meross MS600 presence sensor, namespace Appliance.Control.Sensor.LatestX.
   *
   * Issue #582. It reports a light level in lux and a presence value, either on
   * its own or together, and pushes one of these every few seconds.
   */
  ms600Lux: {
    issue: 582,
    payload: {
      latest: [
        {
          channel: 0,
          data: {
            light: [
              { timestamp: 1721487553, value: 181 },
            ],
          },
        },
      ],
    },
  },
  ms600LuxDark: {
    issue: 582,
    // The same shape with the light reading at zero, which is what a sensor in
    // a dark room sends
    payload: {
      latest: [
        {
          channel: 0,
          data: {
            light: [
              { timestamp: 1721487553, value: 0 },
            ],
          },
        },
      ],
    },
  },
  /** presence value 2 is 'presence', 1 is 'absence' - see value2Label */
  ms600Presence: {
    issue: 582,
    payload: {
      latest: [
        {
          channel: 0,
          data: {
            presence: [
              {
                distance: 3060,
                times: 951,
                timestamp: 1721487660,
                value: 2,
              },
            ],
          },
        },
      ],
    },
  },
  ms600Absence: {
    issue: 582,
    payload: {
      latest: [
        {
          channel: 0,
          data: {
            presence: [
              {
                distance: 3060,
                times: 0,
                timestamp: 1721505618,
                value: 1,
              },
            ],
          },
        },
      ],
    },
  },
}
