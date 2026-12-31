# Change Log

All notable changes to `@homebridge-plugins/homebridge-meross` will be documented in this file.

## v10.24.0 (Pending Release)

### Changed

- chore(github): let Dependabot check for updates once a month, with small updates together
- feat(ui): use the shared settings page, and really remove devices with the remove buttons
- fix(ui): give the settings page the same look as in the other plugins
- chore(github): use the default code scanning of github, without a workflow file
- chore(lint): turn off three old rules for vue files
- chore(deps): dependency updates

## v10.23.3 (2026-12-29)

### Changed

- chore(deps): update the antfu eslint config to v11
- fix: keep a device in homekit when local control is forced and it has no ip address set
- fix: hide a device from homekit when the user asks for it, also when it has an ip address set
- fix: use the connection type set for a device when force local control is on for all others
- fix(hub): always use the cloud for a hub, so its smoke and leak sensors keep working
- fix(thermostat): show an mts200 or mts205 as on while the room is warm, so it can be turned off
- fix(hub): show no response for a leak sensor after a restart until the hub has reported it
- fix(garage): stop showing a door as opening or closing after the command to it failed
- fix(sensor): keep the full status of a presence sensor out of the normal log
- fix: keep all devices in homekit when meross sends an empty device list
- fix(garage): show the real state of a door when the answer to a command comes too late
- fix(hub): show no response for a smoke, leak or contact sensor that the hub reports as offline
- chore(deps): dependency updates

## v10.23.2 (2026-12-29)

### Changed

- docs: use the new certified by homebridge badge in the readme
- fix(mqtt): never send a command later when it was already reported as failed
- fix(heater): turn off a plug shown as a heater or cooler that is still on after a restart
- fix(http): keep the saved login and keep trying when meross has a server problem at startup
- fix(valve): stop homebridge from crashing when turning off a mode of a radiator valve fails
- fix(log): leave the user key of a device or account out of the log
- fix(heater): turn off a plug shown as a heater or cooler when its sensor stops reporting
- fix: show no response for a restored accessory until its device is set up
- fix(heater): show a plug shown as a heater or cooler as on when it is turned on by hand
- chore(deps): dependency updates

## v10.23.1 (2026-12-28)

### Changed

- fix(schema): list the settings as properties, and the required fields of each device

## v10.23.0 (2026-12-27)

### Changed

- feat: add support for the em16p energy monitor (#841)
- feat: add support for the msl320chk light strip and the ms100fh hub sensor
- fix: follow the device logging setting for online and offline messages (#842)
- chore(deps): dependency updates

## v10.22.0 (2026-12-13)

### Changed

- feat: add support for the mpd100p outdoor dimmer plug (#832)
- feat: add support for the mss301 plug (#836)
- fix(light): stop a dragged brightness slider stuttering and jumping back (#840) (@aRamadi)
- chore(deps): dependency updates

## v10.21.1 (2026-11-22)

### Changed

- fix(fan): preserve safe MFC100 power and speed transitions (#830) (@aquilesr23)
- fix(fan): power the mfc100 on before setting a speed while it is off
- fix(fan): reset a cached speed range so the mfc100 speed slider reaches 100%
- fix(fan): remember the mfc100's top speed, so its speed steps are right from the start
- fix(fan): read a small mfc100 speed from home as speed 1, not as turning the fan off
- fix(fan): log each mfc100 power and speed change from home at debug level
- fix(fan): move the mfc100 to a new fan service, so home reads its speed range again (#830)
- fix(light): send the new colour, not the old one, when home sets hue and saturation together (#831)
- chore(deps): dependency updates

## v10.21.0 (2026-11-14)

### Changed

- fix(ui): let a hub's sensors be hidden one by one from the my devices tab (#816)
- feat: add support for the mss815 in-wall switch (#813)
- fix(thermostat): give the mts960 its own handler, so it shows its temperature and mode (#809)
- ci: update github actions to their latest versions (#820)
- fix: apply a heater or cooler's linked temperature only when it is a number, including zero (#814) (@tbaur)
- fix: ignore a device address that is a pasted url or has credentials, instead of using it (#814) (@tbaur)
- fix: stop a local device request from following a redirect (#814) (@tbaur)
- fix: give Meross cloud requests a timeout, and wait longer between retries during an outage (#815) (@tbaur)
- fix: keep a local device in homekit when its address is ignored, so its room and automations stay
- test: check the cloud request timeout against 30 seconds, so the test fails without it
- fix: keep retrying the meross cloud while the network is unreachable or refuses the connection
- fix: show the power in use with decimals, instead of rounding it to a whole watt
- fix(lights): keep adaptive lighting on after a restart when it ran while the light was off
- fix(hub): show whether an ms200 door or window sensor is open or closed
- fix(hub): show smoke, heat and test alarms from the gs559a and ma151 smoke alarms (#803)
- fix(hub): show the ms130 sensor's temperature and humidity, which it names differently (#803)
- fix(hub): show a hub sensor's battery level as the hub reports it
- feat: add support for the ms405 water leak sensor
- fix(hub): show an ms100 sensor's new reading when the hub sends it, not at the next poll
- fix(thermostat): use onoff for the MTS215 target state and state for the current one (#824) (@marcaicart)
- chore: leave CLAUDE.md out of the published package
- feat(fan): add an option to hide a fan's light from homekit (#827) (@aquilesr23)
- feat(logging): name a device in the log by its configured name (#829) (@aquilesr23)
- fix(fan): set the speed steps from the fan's own top speed, so 3-speed fans reach 100% (#828) (@aquilesr23)
- ci: publish releases with node.js v26, the current lts
- chore(deps): dependency updates

## v10.20.1 (2026-10-18)

### Changed

- chore(deps): dependency updates

## v10.20.0 (2026-08-16)

### Changed

- feat: recognise the MA151 smoke alarm that pairs with the MSH450 hub (#803)
- fix: give the MS130 and MS130H a handler, so they stop appearing as an empty accessory (#803)
- fix: read a hub sensor's temperature and humidity whatever the model names them (#803)
- chore(deps): dependency updates

## v10.19.2 (2026-08-11)

### Changed

- fix: keep saving eve history for a device with a slash in its name
- fix: write eve history atomically, so an interrupted write cannot corrupt it
- fix: recover from an unreadable eve history instead of retrying forever

## v10.19.1 (2026-08-09)

### Changed

- docs: add node 26 to the supported node versions
- chore: exclude test files and the test config from the published package
- fix: restore debug logging when the plugin runs in a child bridge
- fix: only turn adaptive lighting off when a colour is genuinely chosen elsewhere
- fix: send a colour change when only the saturation moves, and mend the al cleanup
- fix: keep the cloud accessories when the device list could not be fetched
- fix: stop the hub's follow-up request growing on every poll until it fails
- fix: stop the polling timers on shutdown for a local-only setup, not just a cloud one
- fix: stop the garage's quick polling when the door is operated again mid-close
- fix: apply the smoke sensor's battery reading, instead of failing on every update
- fix: reject a garage opening time so large it would make the reset timer fire immediately
- test: record what every device handler builds, so a refactor can be shown to change nothing
- fix(ms600): stop writing every incoming message to the warning log
- fix(ms600): accept a light level of zero, so a dark room is reported as dark
- test: check the device handlers against payloads real devices sent
- chore(deps): dependency updates

## v10.19.0 (2026-08-01)

### Changed

- feat: add support for the mss110c single channel plug (#802)
- chore(deps): dependency updates

## v10.18.0 (2026-07-30)

### Changed

- chore: add a test setup with tests for the shared helper functions
- chore(github): run the build and tests in ci, on node 22, 24 and 26
- chore: use the same lint setup across every plugin
- chore: add a changelog:sync script to populate the pending section from the commits
- chore: count a repeated commit subject once when syncing the changelog
- chore(github): check the changelog against the commits in ci
- feat(thermostat): honour SummerMode on MTS215/MTS215B (#799) (@marcaicart)
- chore(deps): dependency updates

## v10.17.1 (2026-07-28)

### Changed

- fix(thermostat): use GET for Sensor.Latest on MTS215/MTS215B (#799) (@marcaicart)

## v10.17.0 (2026-07-27)

### Changed

- docs: point the beta version link at this plugin's wiki
- chore(branding): store the plugin header in the standard branding folder
- chore(github): allow the codeql scan to be started manually
- chore(deps): bump p-queue from 9.3.1 to 9.3.2 (#795)
- chore(github): stop concurrent release runs racing for the same version
- chore(github): use the shared homebridge action to deprecate past pre-releases
- feat: add humidity, window-open, frost and overheat protection for the MTS215 and MTS215B thermostats (#798) (@marcaicart)
- feat(ui): add, remove and hide devices from the config via the my devices tab
- style(ui): standardise the custom ui layout and sync the support tab with the readme
- feat(ui): add a remove all devices action to the my devices tab
- chore: declare the supports-hap transport keyword for the homebridge ui
- fix(ui): let the MTS300 be filed under thermostats in the my devices tab, instead of not matching any category
- chore(deps): dependency updates
- docs(changelog): list every unreleased commit in the pending section

## v10.16.5 (2026-07-18)

### Changed

- chore: remove the looking-for-maintainers message
- chore(github): update the setup-node action to v7
- chore(deps): dependency updates

## v10.16.4 (2026-07-14)

### Changed

- fix: never pass external accessories to the homebridge cache so saving no longer fails (#792)

## v10.16.3 (2026-07-13)

### Changed

- fix: correct the thermostat devices section title in the config schema

## v10.16.2 (2026-07-13)

### Changed

- fix: treat the PSX340 as a HomeKit native model so it can be excluded (#783)

## v10.16.1 (2026-07-13)

### Changed

- fix: use position control for rollers with hardware version 9.0.0 (#770)
- chore: dependency updates

## v10.16.0 (2026-07-12)

### Changed

- fix: clarify config uses meross email not username (#786)
- chore: update actions/checkout to v7
- chore: remove stray exit 1 from deprecation workflow
- chore: dependency updates
- docs: note homebridge v2 support in prerequisites (#782)
- feat: add support for the PSX340 power strip (#783)
- feat: add support for MRS200 and MST200 subdevices
- feat: add PSX340 and MRS200 to the config schema model lists

## v10.15.2 (2026-06-03)

### Changes

- fix(platform): do not serialize hidden accessories to the cache
- chore: dependency updates

## v10.15.1 (2026-05-05)

### Changed

- chore: dependency updates

## v10.15.0 (2026-05-04)

### Changed

- remove node 20 from build workflow
- feat: show/hide devices in custom ui device list (#732) (@burtherman)
- fix: fix js syntax errors in config schema file
- chore: dependency updates

## v10.14.0 (2026-04-09)

### Added

- feat: added new thermostat models

### Changed

- chore: remove official node 20 support
- chore: dependency updates

## v10.13.1 (2026-04-06)

### Fixed

- fix: 'default' connection resolved as unknown

## v10.13.0 (2026-04-05)

### Added

- added `MS130` to hub subdevice models
- added `MRS105` to roller models

### Changed

- dependency updates + code lint fixes

### Fixed

- fix: correct night white mode characteristic
- fix: missing param in subdevice retry call
- fix: device name mutation in garage channels
- fix: null safety for mqtt message header
- fix: missing param in mqtt queued retry
- fix: wrong property name in error logging
- fix: mqtt memory leak on command timeout
- fix: fakegato unsubscribe removing wrong service
- fix: fakegato immediate callback missing averaging
- fix: HP110A incorrectly mapped as switch
- fix: undefined brightness step in fan device
- fix: extra bracket in mqtt error log
- fix: default connection value mismatch
- fix: mqtt disconnect not clearing state
- fix: string radix in fakegato toString call
- fix: incorrect unit casing in eve characteristic

## v10.12.0 (2026-02-28)

### Added

- support new models
  - `MSS100` `MOP320` `MTS100` `MTS150P` `MST100` `MTS205` `P11` `R10` `R11` `R21` (beta)

### Changed

- dependency updates + maintenance

## v10.11.0 (2026-02-15)

### Added

- add garage model `MSG150` (beta)
- add hub model `MSH450` (beta)

### Changes

- determine debug mode from `-D` flag
- updated dependencies
- updated dependencies + lint rules
- update workflow action versions
- fix deprecate past releases script

## v10.10.3 (2025-12-05)

### Changes

- update readme badges (use `shields.io`)
- update workflows and npm publish via oidc
- dependency updates

## v10.10.2 (2025-07-24)

### Other Changes

- dependency updates

## v10.10.1 (2025-07-18)

### Other Changes

- add maintainer message

## v10.10.0 (2025-07-13)

### Notable Changes

- fix custom plugin config modal styles in ui 5
- fix eve characteristics for hb 2
- fix custom characteristics for hb 2

### Other Changes

- fix plugin name in release workflow
- add permissions to workflows
- improvements to the deprecate workflow

## v10.9.0 (2025-07-12)

⚠️ This plugin no longer officially supports Node `v16` and `v18`, however there is no reason why it shouldn't work on these versions.

### Notable Changes

- set `strictValidation` to `true` in the config schema file

### Other Changes

- github repo maintenance

## v10.8.4 (2025-04-19)

### Changed

- updated dependencies

## v10.8.3 (2025-03-22)

### Changed

- updated dependencies

### Fixed

- fix hap-nodejs permissions for hb2

## v10.8.2 (2025-02-24)

### Changed

- updated dependencies

## v10.8.1 (2024-12-12)

### Changed

- Bump `node` recommended versions to `v18.20.5` or `v20.18.1` or `v22.12.0`
- Dependency updates

### Fixed

- Issue with `MSG100` on node 22: `Missing expected CR after response line`

## v10.8.0 (2024-10-13)

### Added

- Support for `MS200` and `MSH400`

### Changed

- Support node 22
- Bump `node` recommended versions to `v18.20.4` or `v20.18.0` or `v22.9.0`
- Updated HomeKit and Matter native ignore list
- Updated dependencies

## v10.7.0 (2024-07-22)

### Added

- Support for `MS600` presence sensor

## v10.6.1 (2024-07-20)

### Fixed

- Do not require a new 2FA code when restarting plugin when a valid access token still exists

## v10.6.0 (2024-07-20)

### Added

- Support `MSP844` power strip

### Changed

- Updated `eslint` and use new code style

## v10.5.1 (2024-07-13)

### Fixed

- fix a login issue with using 2fa

## v10.5.0 (2024-07-13)

### Added

- Support (beta) `MS100F` temperature sensor
- Support (beta) thermostat `MTS960`

### Changed

- Add MSH300HK to IgnoreHKNative in constants.js (#572) (@LWatso99)

## v10.4.1 (2024-07-13)

### Changed

- Fixed for `hap-nodejs` v1.0.0
- Updated dependencies
- Bump `node` recommended versions to v18.20.4 or v20.15.1

## v10.4.0 (2024-03-25)

### Added

- Support `SP425FW`
- Enable Power Strips (#569) (@ZeliardM)
  - Expose multichannel switch/outlet devices as a single HomeKit power strip accessory

### Changed

- Bump `node` supported versions to v18.19.1 or v20.11.1
- Updated dependencies

## v10.3.0 (2023-12-30)

⚠️ Some things of note:

- The recent updates to the plugin are in response to upcoming changes to the Meross API
  - You may have received an email from Meross about this ([#556](https://github.com/homebridge-plugins/homebridge-meross/issues/556))
- The plugin will now store your Meross access token (when using cloud/hybrid connection) in the Homebridge storage directory:
  - This allows the plugin to persist your access token between Homebridge restarts
  - The plugin no longer needs to create a login session every time Homebridge starts
  - The plugin should initialise slightly faster when the token is available
  - Users using MFA/2FA on their Meross account will no longer need to update their config every time they restart Homebridge
  - If the stored token has expired, the plugin will attempt once to refresh the token when initialising and store the new one (when MFA/2FA is not enabled on your Meross account)
- If you are using MFA/2FA on your Meross account:
  - You will need to update the plugin config to include the current code from your authenticator app, otherwise the plugin will not be able to log in
  - The code is only valid for 30 seconds, so you will need to update your config and restart Homebridge within this time
  - If your stored access token becomes invalid/expires, you will need to update your config with the current code and restart Homebridge
  - I am unsure right now how long the access token is valid for!

### Added

- persist access token for fewer logins
- config option to show Meross user key in the log when logging in
  - this used to only show when running beta versions of the plugin
  - for some security, this has been made an option in the config rather than always showing it
- auto-redirect http calls for users needing different Meross domain

### Fixed

- device config setup

## v10.2.8 (2023-12-29)

### Changed

- Updated HomeKit native ignore list

### Fixed

- Login issues

## v10.2.7 (2023-12-28)

### Fixed

- Assume local connection when `userkey` is present in config

## v10.2.6 (2023-12-27)

### Changed

- Updated dependencies
- Updated sign-in API

## v10.2.5 (2023-12-25)

### Fixed

- Initialisation issue - incorrectly logging plugin as disabled

## v10.2.4 (2023-12-25)

Merry Christmas! :christmas_tree:

### Fixed

- Fix a setup combination of cloud and local devices

## v10.2.3 (2023-12-24)

### Changed

- API URLs

### Fixed

- Fan device configuration

## v10.2.2 (2023-12-22)

### Fixed

- Added configuration section for thermostat devices

## v10.2.1 (2023-12-22)

### Changed

- Updated HomeKit native ignore list
  - Adding MSS120BR as a HomeKit device (#553) (@djpadz)
  - also added MSS630
- updated dependencies

### Fixed

- fix devices not appearing when forcing local control but credentials still in config
- Mixed case UUIDs are not found in the deviceConf object (#547) (@mrBudgie)

## v10.2.0 (2023-12-15)

### Added

- Support for fan device `MFC100`

### Changed

- Bump `node` supported versions to v18.19.0 or v20.10.0
- Updated dependencies

## v10.1.0 (2023-12-03)

### Added

- Support for `MSS105`, `MSS115`, `MSS120`

### Changed

- Updated HomeKit native ignore list
- Updated Matter native ignore list
- Bump `node` supported versions to v18.18.2 or v20.10.0
- Updated dependencies

## v10.0.0 (2023-10-17)

### Added

- Option to ignore Matter devices (this list will grow over time as users report their Matter devices)

### Changed

- Updated HomeKit native ignore list
- Updated dependencies
- Bump `node` supported versions to v18.18.2 or v20.8.1

### Removed

- Support for node 16

## v9.2.6 (2023-09-18)

⚠️ Note this will be the last version of the plugin to support Node 16.
- Node 16 moves to 'end of life' on 2023-09-11 ([more info](https://nodejs.org/en/blog/announcements/nodejs16-eol))
- This is in-line with the Homebridge guidelines on supporting node versions ([more info](https://github.com/homebridge/homebridge/wiki/How-To-Update-Node.js/))
- If you are currently using Node 16, now is a good time to upgrade to Node 18 or 20 (see the link above for more info)

### Changed

- Allow roller percentage position for MRS100 hardware version `7.0.0`
- Added template for MFC100 fan controller, although ignored if HK ignore list is set to true

## v9.2.5 (2023-08-28)

### Changed

- Update `axios` to `v1.5.0`

## v9.2.4 (2023-08-26)

### Changed

- Improve error logging for locally configured devices when missing the `model` config property

## v9.2.3 (2023-08-19)

### Changed

- Config UI: changed "Serial Number (UUID)" to "Device UUID" to prevent any confusion about what to enter
  - Also added a description to these fields to explain that these appear in the Homebridge log when the plugin starts
- Bump `node` recommended versions to v16.20.2 or v18.17.1 or v20.5.1

### Fixed

- Also use MRS100 roller positioning for hardware versions `8.0.0`

## v9.2.2 (2023-07-24)

### Changed

- Updated HomeKit native ignore list

## v9.2.1 (2023-07-21)

### Added

- Support for MSS425FC

### Changed

- Bump `node` recommended versions to v16.20.1 or v18.17.0 or v20.5.0

### Fixed

- Leak device status
- Initialisation issue with roller device with location devices

## v9.2.0 (2023-07-18)

### Added

- MSS210P, MSP843P and MSL120DA device support
- Support for MRS100 models that have % position capabilities
- Beta support for: MS400 leak sensor and MTS200 thermostat device

### Changed

- Bump `node` recommended versions to v16.20.1 or v18.16.1 or v20.4.0
- Updated dependencies

Thanks to @ggfunnn, @Rowbby and @DeadlyVirez for help with implementing some of these new device types 🚀

## v9.1.0 (2023-05-01)

### Added

- MSS315 device support

### Changed

- README updates
- Dependency updates

## v9.0.5 (2023-04-22)

### Changed

- Bump `node` supported versions to v16.20.0 or v18.16.0 or v20.0.0
- Updated dependencies

## v9.0.4 (2023-04-20)

### Fixed

- Fix to accommodate Meross API change

## v9.0.3 (2023-04-16)

### Changed

- Fix custom configs for cloud devices
- Reduce minimum `homebridge` version to v1.4
- Bump `node` recommended versions to v16.20.0 or v18.16.0

## v9.0.2 (2023-04-05)

### Changed

- Simplify log welcome messages
- Bump `node` recommended versions to v16.20.0 or v18.15.0

## v9.0.1 (2023-03-11)

### Fixed

- Login issue

## v9.0.0 (2023-03-11)

### Breaking

- Remove official support for Node 14
- Remove option to disable plugin - this is now available in the Homebridge UI
- Remove option for debug logging - this will be enabled when using a beta version of the plugin
- Remove individual accessory logging options to simplify the config

### Added

- Support for:
  - MSS305 outlet (thanks @filipef101!)
  - MSS570M as a dimmer switch
- Support for custom login domain (thanks @filipef101!)

### Changed

- Updated HomeKit native ignore list
- Bump `homebridge` recommended version to v1.6.0 or v2.0.0-beta
- Bump `node` recommended versions to v16.19.1 or v18.15.0
- Updated dependencies

### Fixed

- Fix brightness command for MSL100D

## v8.5.3 (2023-01-24)

### Changed

- Remove debug (error) logging from hubs
- Updated dependencies

## v8.5.2 (2023-01-22)

### Fixed

- Homebridge characteristic warnings for MSH300 hub MS100 subdevices (again!)

## v8.5.1 (2023-01-20)

### Changed

- Updated HomeKit native ignore list
- Updated dependencies

### Fixed

- Homebridge characteristic warnings for MSH300 hub MS100 subdevices

## v8.5.0 (2022-12-18)

### Added

- Support for MSS425ER and MOD150

### Changed

- `MSH300HK` removed from native HomeKit ignore list as there may be subdevices that are not native
  - If this change affects you with an unwanted subdevice appearing, please open an issue
- Allow for homebridge 2.0 beta

### Fixed

- Fixed logic in local model check

## v8.4.0 (2022-11-10)

### Added

- Support for MSL450

### Changed

- Updated HomeKit native ignore list
- Bump `node` recommended versions to v14.21.1 or v16.18.1 or v18.12.1

## v8.3.1 (2022-09-26)

### Fixed

- Node versions in package.json (thanks @eburairu!)

## v8.3.0 (2022-09-25)

### Added

- Support for MTS200B
- Work in progress support for Meross GS559AH smoke alarm

### Changed

- Updated HomeKit native ignore list
- Correct parameters for `updatePlatformAccessories()`
- Updated `homebridge` recommended version to v1.5.0
- Bump `node` recommended versions to v14.20.1 or v16.17.1
- Updated dev dependencies

## v8.2.0 (2022-06-08)

### Added

- **New Devices**
  - Model SP425EW

### Fixed

- A potential issue showing errors in the logs

## v8.1.1 (2022-06-05)

### Changed

- Updated HomeKit native ignore list
- Bump `node` recommended versions to v14.19.3 or v16.15.1

## v8.1.0 (2022-05-29)

### Added

- **New Devices**
  - MSL610 light device

## v8.0.1 (2022-05-28)

### Changed

- More fixes and refactoring

## v8.0.0 (2022-05-28)

### Potentially Breaking Changes

⚠️ The minimum required version of Homebridge is now v1.4.0
⚠️ The minimum required version of Node is now v14

### Changed

- Changed to ESM package
- Bump `node` recommended versions to v14.19.3 or v16.15.0
- Updated HomeKit native ignore list

## v7.10.1 (2022-04-14)

### Fixed

- Cloud login issues

## v7.10.0 (2022-03-29)

### Added

- Support MSS510XR

## v7.9.1 (2022-03-20)

### Changed

- Bump `node` recommended versions to v14.19.1 or v16.14.2
- Bump `axios` to v0.26.1
- Bump `mqtt` to v4.3.7

## v7.9.0 (2022-02-27)

### Added

- Support MSS425EX
- Support MSS120BR

### Changed

- Updated HomeKit native ignore list

## v7.8.1 (2022-02-27)

### Changed

- Updated HomeKit native ignore list
- Bump `axios` to v0.26.0
- Bump `mqtt` to v4.3.6
- Bump `node` recommended versions to v14.19.0 or v16.14.0

## v7.8.0 (2022-02-08)

### Added

- Support MSL120M
- Custom characteristics to Meross Baby Monitor to allow setting of the four light effects
- Template for MTS200 thermostat

### Changed

- Bump `homebridge` recommended version to v1.4.0
- Bump `mqtt` to v4.3.5

## v7.7.0 (2022-01-22)

### Added

- **New Devices**
  - MSS210R added to supported list
- **Sensor Hub Devices**
  - Added option to hide/ignore individual subdevices from Homebridge/HomeKit

### Changed

- Bump `axios` to v0.25.0
- Bump `node` recommended versions to v14.18.3 or v16.13.2

## v7.6.1 (2022-01-08)

### Changed

- Updated HomeKit native ignore list
- Bump `mqtt` to v4.3.4

### Fixed

- Plugin crash for older versions of Homebridge

## v7.6.0 (2022-01-05)

### Added

- **New Devices**
  - HP110A and HP110AHK baby light/sound devices added to supported list
    - This device will be published as an external `Television` service and will need to be added separately to HomeKit
    - It will let you control the on/off state of the sound, change the music and the volume
    - These devices can be configured using the new `babyDevices[]` configuration item
  - MSL320CR added to supported list

### Changed

- Updated HomeKit native ignore list ([PR #390](https://github.com/homebridge-plugins/homebridge-meross/pull/390))
- Plugin will log HAPNodeJS version on startup
- Bump `mqtt` to v4.3.2
- Bump `homebridge` recommended version to v1.3.9

## v7.5.0 (2021-12-29)

### Added

- **New Devices**
  - MSS565X added to supported list

### Changed

- Updated HomeKit native ignore list
- Updated dependencies

## v7.4.2 (2021-12-26)

### Changed

- Bump `mqtt` to v4.3.1

### Fixed

- Brightness fix for MSL100R dimmer

## v7.4.1 (2021-12-21)

### Changed

- Some config options rearranged for easier access

## v7.4.0 (2021-12-21)

### Added

- **New Devices**
  - MSS310X added to supported list
  - MSS426F added to supported list
  - MSS510K and MSS510S added to supported list
- **Simulations**
  - Expose a single-channel device as a `Heater` or `Cooler` accessory type, using the current temperature value from another Meross, eWeLink or Govee sensor (eWeLink and Govee sensors will not work with HOOBS)
  - Current temperature values from sensors will be cached in the homebridge storage directory to allow my other plugins to create `Heater` and `Cooler` accessories with the temperature values
- **Configuration**
  - A `connection` option to globally configure which connection type to use (this does **not** take priority over any `connection` option set for an individual device)
  - To clarify the connection methods:
    - **`hybrid`** will attempt local connection first using the IP provided by Meross, if control fails then cloud control will be used (only available when Meross username and password are configured)
    - **`cloud`** will only attempt cloud connection (useful when devices are located on a separate network, only available when Meross username and password are configured)
    - **`local`** will only attempt local connection using a device IP that **must** be configured (available when meross username and password are configured **or** if the Meross userkey is configured)

### Changed

- Plugin will show an error if local control is forced for a device which does not have a manual IP set

### Fixed

- Verify local update for device is for correct device and not different device which has changed IP
- Brightness fix for MSS560M dimmer

## v7.3.1 (2021-12-09)

### Fixed

- A `disabling plugin` notice when just the userkey is configured (issue #376)

## v7.3.0 (2021-12-08)

### Added

- **New Devices**
  - MSXH0 humidifier added to supported list

### Changed

- Plugin will now format and check for valid user key, otherwise will ignore config entry
- Updated HomeKit native ignore list
- Bump `homebridge` recommended version to v1.3.8
- Bump `node` recommended versions to v14.18.2 or v16.13.1

### Fixed

- `messageId` increased from 16 to 32 random characters, appears to fix local control for newer device firmware

## v7.2.0 (2021-11-03)

### Added

- **New Devices**
  - MDL110 added to supported list
  - MSL120DBR added to supported list
  - MSS110NR added to supported list

### Changed

- Updated HomeKit native ignore list

## v7.1.2 (2021-10-31)

### Changed

- Updated HomeKit native ignore list

## v7.1.1 (2021-10-27)

### Changed

- Bump `node` recommended versions to v14.18.1 or v16.13.0
- Bump `axios` to v0.24.0

### Fixed

- Fixed an issue for HOOBS users related to the fakegato library

## v7.1.0 (2021-10-20)

### Added

- **New Devices**
  - MSS560M added to supported list

### Fixed

- An Eve app 'no data' gap for garage devices when restarting the plugin

## v7.0.0 (2021-10-16)

### Added

**See ⚠️ for breaking changes**

- **New Devices**
  - MSH300HK added to supported list
  - MSL320CPR added to supported list
  - MSS426 added to supported list
  - MSS620R added to supported list
  - MTS150 added to supported list
- **Configuration**
  - A `connection` option per device to choose between
    - `default` (hybrid) - the plugin will attempt local control with the provided IP, and revert to cloud control if necessary
    - `cloud` - local control will be skipped and the plugin will force cloud control
    - `local` - the plugin will only attempt local control (the device IP must be configured)

### Changed

- ⚠️ For devices currently using cloud control, the plugin will now first attempt to control the device locally using the network IP provided by Meross. If this local attempt fails for any reason, the plugin will revert to cloud control as before.
- Updated HomeKit native ignore list
- Supply more information to the log about an unsupported MSH300 subdevice
- Recommended node versions bumped to v14.18.1 or v16.11.1
- Recommended Homebridge bumped to v1.3.5
- Bump `axios` to v0.23.0

### Fixed

- An issue showing Eve historical data for garage doors
- An error when trying to unregister a hidden accessory from Homebridge

### Removed

- ⚠️ The deprecated `devices` setting has been removed
- ⚠️ `hybridMode` setting has been removed

## v6.13.2 (2021-10-03)

### Changed

- Small changes to RGB light devices
- Bump `axios` to v0.22.0

## v6.13.1 (2021-09-30)

### Changed

- Recommended node versions bumped to v14.18.0 or v16.10.0

### Fixed

- Increased MSS426S channel count from 6 to 7
- Fixed a purifier speed mapping issue

## v6.13.0 (2021-09-28)

### Added

- **New Devices**
  - MAP100 purifier added to supported list
  - MSS426S added to supported list

### Changed

- Updated HomeKit native ignore list

## v6.12.0 (2021-09-14)

### Added

- **New Devices**
  - MSS620BR added to supported list
  - MSS710R added to supported list

### Fixed

- GitHub issue link for devices awaiting support

## v6.11.0 (2021-09-09)

### Added

- **New Devices**
  - MTS100 added to supported list (MTS100V3)

### Changed

- `configureAccessory` function simplified to reduce chance of accessory cache retrieval failing
- Bump `axios` to v0.21.4

### Fixed

- Colour (rgb, cct) functions for supported bulbs (including response times and adaptive lighting)

## v6.10.0 (2021-09-05)

### Added

- **New Devices**
  - MDL110M added to supported list (unconfirmed working)
  - MSS110RTL added to supported list

### Changed

- Updated HomeKit native ignore list
- Recommended node version bumped to v14.17.6
- Bump `axios` to v0.21.3

## v6.9.2 (2021-08-30)

### Changed

- Updated HomeKit native ignore list

### Fixed

- An issue preventing MSG200 from polling for status

## v6.9.1 (2021-08-27)

### Changed

- Make timeout error logging more consistent

### Fixed

- An issue displaying the correct status of MSG100/MSG200
- An issue that disabled the plugin when the initial http connection failed

## v6.9.0 (2021-08-25)

### Added

- **New Devices**
  - MSS210RTL added to supported list
  - MSL320CP added to supported list

### Changed

- More understandable logging on timeout when controlling a device
- Use `p-timeout` instead of `promise-timeout` for mqtt timeout

### Fixed

- An issue initialising a multichannel device when the main accessory has been hidden

## v6.8.0 (2021-08-22)

### Added

- **Configuration**
  - Option to globally ignore and remove HomeKit-native devices (for a small number of models so far, work in progress)
- **New Devices**
  - MSL320C added to supported list

### Changed

- Polling errors will now only be shown in debug mode (offline/online entries will still show, as will errors when controlling a device)

### Fixed

- Attempt to fix a couple of small issues when controlling MOD100 diffuser
- Fix a `ResetTotal` characteristic warning for single-channel outlets

## v6.7.2 (2021-08-17)

### Fixed

- Fixed a polling issue for the MRS100
- Fixed repeated `reported [offline]` messages for local devices

## v6.7.1 (2021-08-17)

### Fixed

- Fixed a `Cannot read property 'LastActivation' of undefined` issue

## v6.7.0 (2021-08-16)

### Added

- **Eve History**
  - For single-channel outlets that have energy monitoring, historical power data is now available, along with an approximate total consumption (kWh) value
  - For garage devices, history data available - last opening time and open count
  - For MS100 sensors, graphs will show with historical temperature and humidity values
- **New Devices**
  - MSL120J added to supported list

## v6.6.0 (2021-08-12)

### Added

- **Hybrid Mode**
  - This mode can be turned on from the 'Optional Settings' section of the config
  - If a local IP for a cloud device is provided by Meross, then the plugin will attempt to control the device locally. If this fails for any reason then the request will be sent via the cloud as before
  - I would eventually like to remove this option and have this hard-coded as _the way_ the plugin works, but I don't want to make a breaking change for now
- **New Devices**
  - MSL100R added to supported list
  - MSL120DR added to supported list
  - MSS120B added to supported list
- **All Devices**
  - Set a user key _per_ device, can be useful if the device is registered to a different Meross account that defined in the 'Optional Settings'
  - Initial device information will be displayed in the log when an accessory initialises and debug mode is on
- **Eve History**
  - On/Off history graphs added for single and multichannel devices when exposed as `Switch`

### Changed

- **All Devices**
  - Option to disable polling has been removed in order to keep cloud device IPs up to date. Cloud and local polling now has a maximum interval of 10 minutes, and if option is set to `0` then this will be increased to 10 minutes.
  - Cloud device IP will now be checked and updated if necessary on every poll run
- **Multi-Channel Devices**
  - Meross channel names will be used for sub-accessories if provided by cloud
- **Garage Devices**
  - ⚠️ MSG200 will now show a separate garage door accessory for the three available channels, you can use the configuration to hide any of the channels you don't use or don't want visible in Homebridge
  - For local devices, when closing garage via HomeKit, the plugin will poll every 3 seconds for status update until either the garage has closed or 15 seconds after the configured operation time when the garage will be marked as open again
- **Plugin UI**
  - Credentials settings moved out of 'Optional Settings' section
  - Some unnecessary placeholders removed
- **Platform Versions**
  - Recommended node version bumped to v14.17.5

### Fixed

- **All Devices**
  - Plugin did not use default `cloudRefreshRate` or `refreshRate` if not configured by the user
- **Multi-Channel Devices**
  - Information like firmware, IP and mac address will now show properly in the Homebridge UI, sometimes this info would not be properly saved by the plugin
  - Hidden sub-accessories will no longer be added as hidden Homebridge accessories

### Removed

- **Plugin UI**
  - Device URL and firmware override options for 'Sensor Devices', at least temporarily, whilst local mode is not supported for the MSH300

## v6.5.0 (2021-08-05)

### Added

- **New Devices**
  - MSS560X added to supported list

## v6.4.0 (2021-08-04)

### Added

- **New Devices**
  - MSS110R added to supported list
  - MSS510H added to supported list

### Changed

- Changed 'Manufacturer' from 'Meross' to 'Meross Technology'
  - This should fix **future** cases of false 'firmware update' alerts
  - Existing accessories will need to be removed from the cache, so they are re-added with this new manufacturer
- **Diffusers & Light Devices**
  - Removed cloud polling force override as real-time updates are now available for these devices
- **Configuration**
  - The `model` field in the device sections will only show for local devices (not needed for cloud devices)

## v6.3.0 (2021-08-03)

### Added

- **Configuration**
  - The plugin settings screen now splits up the 'Device Settings' into different sections
    - You should consider moving the entries from the 'Devices Settings' section (at the bottom) to the appropriate section above
    - No breaking change has been made, but in a future version of the plugin I would like to remove the general 'Device Settings' section
    - Extra configuration options that have been added in this release and in the future will only appear in the specific section to the device type, not the previous 'Device Settings' section
- **All Devices**
  - Plugin will log the user-configurable options and values per accessory when devices are initialised on startup
- **Single-Channel Devices**
  - Added option to expose as an `AirPurifier` homekit accessory type (nice to look at in the home app if by chance you have a purifier connected to an outlet)
- **Light Devices**
  - Added 'Brightness Step' option to specify a step-size on the brightness slider
  - Added 'Adaptive Lighting Shift' option to specify a mired-shift, also can be used to remove the adaptive lighting feature
- **Diffuser Devices**
  - Added 'Brightness Step' option to specify a step-size on the brightness slider
- **New Devices**
  - MSL320M added to supported list
  - MSS550L added to supported list
  - MPD100 (re)added to supported list as a dimmer device
  - Support for MS100 sensor/humidity devices via the MSH300
    - Note that cloud connection is necessary to obtain a subdevice list for the hub

### Changed

- **Light Devices**
  - Plugin will update status (when controlled externally) in real time for cloud devices
- **Diffuser Devices**
  - Plugin will update status (when controlled externally) in real time for cloud devices
  - Set logging level back to user-defined now that it's working

### Fixed

- **Light Devices**
  - Fixed a `this.colourUtils.mr2hk is not a function` issue

## v6.2.0 (2021-08-01)

### Added

- **All Devices**
  - Device online/offline status in the Homebridge log
  - Plugin will show a local device as offline in the plugin ui if the polling has failed due to timeout or `EHOSTUNREACH` (unreachable, normally means the device has lost Wi-Fi connection)
- **Diffusers**
  - Switch between 'colour', 'rainbow' and 'temperature' modes using Eve-only characteristics (create scenes in the Eve app that will appear in the Home app)
- **Single-Channel Outlets**
  - Plugin will now poll every minute for power data for devices that offer this feature (plugin will attempt to check automatically)
  - Current wattage and voltage is available to see in the Eve app
  - Plugin will set the HomeKit 'In Use' status to 'Yes' if the outlet is on and the wattage is above a configurable value
    - This can be useful to set up automations in the Eve app based on whether the wattage has risen above or dropped below a certain value

### Changed

- **Configuration**
  - Plugin will disable if neither of username & password nor user key has been configured
  - Device `connection` setting has been removed, plugin will instead check for a configured `deviceUrl` to determine connection mode
- **Light Devices**
  - ⚠️ On/Off light switches will now be exposed as a `Switch` accessory type (you can change to show it as a light in the Home app, or a fan for the sake of it!)

### Fixed

- **Multi-Channel Outlets**
  - An issue preventing multichannel devices from updating from polled data when exposed as outlets
  - The Homebridge UI will now show the correct status for sub-accessories of a multichannel device
- **Light Devices**
  - Reinstate 'lost' support for MSL120B
- **Diffusers**
  - Bugfixes for MOD-100

## v6.1.1 (2021-07-29)

### Fixed

- An issue preventing local devices from initialising

## v6.1.0 (2021-07-29)

### Added

- **Homebridge UI**
  - More information on the devices tab: connection status, IP address, MAC address and hardware & firmware version
- **New Devices**
  - Initial support for the MOD-100 diffuser - only light control at this stage
- **Configuration**
  - Plugin will now check for duplicate device ID entries in the config and ignore them

### Changed

- ⚠️ **Platform Versions**
  - Recommended node version bumped to v14.17.4
  - Recommended homebridge version bumped to v1.3.4
- **Single Channel Devices**
  - The plugin will try to auto-detect whether 'Toggle' or 'ToggleX' namespace is used

## v6.0.0 (2021-07-28)

### Important Note

- This new release changes the way that locally controlled devices are managed/configured
- It also brings in the functionality of `homebridge-meross-cloud` plugin
- When updating from v5, your HomeKit accessories will most likely be reset (due to config changes)
- It is recommended to use the Homebridge/HOOBS UI to reconfigure your locally controlled devices
- See the full change log below for more details

### Added

- **Cloud Control**
  - Support for cloud devices (bringing the functionality of `homebridge-meross-cloud` into this plugin)
  - Device MQTT connections so any external changes to devices should be reflected in HomeKit in real time
    - This makes cloud polling no longer necessary, so is now disabled by default, you can re-enable this in the plugin settings
- **Local Control**
  - The use of an account key for local device control
    - The key will automatically be obtained if your Meross credentials are present
    - Docs to find this account key are available in the wiki
    - The use of this account key makes the device `messageId`, `sign` and `timestamp` redundant and these options have been removed
    - It is necessary to also configure the serial number (uuid) per the device in the configuration
    - **⚠️ Your local devices will not work with this version unless you configure the account key and serial number (uuid)**
- **New Devices**
  - MSG100 cloud support added
  - MRS100 cloud and local support added
- **Adaptive Lighting**
  - Adaptive Lighting for supported light bulbs
- **Logging**
  - Logging level on a per-accessory basis, which can be helpful when wanting to debug a specific accessory
- **Configuration Validation**
  - More configuration validation, logging if you have entries that are incorrectly configured or unused
- **No Response Label**
  - Promise-based device control, so the plugin should show a device as 'No Response' if controlling an accessory has failed

### Changed

- ⚠️ All switch/outlet devices will be now exposed to HomeKit by default as a `Switch` (both cloud and local devices)
  - A new configuration setting has been added if you prefer for your device to be exposed as an `Outlet`
- ⚠️ Cloud multi-channel devices will now appear as separate accessories
  - An extra 'All On/Off' accessory will be shown in HomeKit
  - You can use the 'Hide Channels' setting to hide channels you don't use, including the 'All On/Off' accessory

## v5.0.3 (2021-06-15)

### Changed

- Housekeeping and updated dependencies.

## v5.0.2 (2020-03-25)

### Changed

- Fixed an issue where MSL-120 payload fails to be read.
- Updated dependencies.

## v5.0.1 (2020-03-19)

### Changed

- Fixed an issue with `config.schema.json` where it wouldn't save changes to `refreshRate`.
- Added the ability to enter a custom value for `garageDoorOpeningTime`.
- Updated dependencies.

## v5.0.0 (2021-03-14)

### Breaking Changes

- The Plugin has been changed from an `accessory` type to a `platform` type.
- You will have to change you config completely if you update to this version.
  - You can take your current `accessory` and move it to the platform config.
  - See (Specific Model Configurations)[https://github.com/homebridge-plugins/homebridge-meross/wiki/Specific-Model-Configurations] Wiki for more examples.
  - Example:
  #### Before:
  ```json
  "accessories": [
      {
        "model": "MSS620",
        "name": "Outlet",
        "deviceUrl": "192.168.1.1",
        "channel": 0,
        "messageId": "abcdefghijklmnopqrstuvwxyz123456789",
        "timestamp": 123456789,
        "sign": "abcdefghijklmnopqrstuvwxyz123456789",
        "accessory": "Meross"
      }
  ]
  ```
  #### After:
  ```json
  "platforms": [
      {
      "name": "Meross",
      "devices": [
          <This_is_from_above>
          {
          "model": "MSS620",
          "name": "Outlet",
          "deviceUrl": "192.168.1.1",
          "channel": 0,
          "messageId": "abcdefghijklmnopqrstuvwxyz123456789",
          "timestamp": 123456789,
          "sign": "abcdefghijklmnopqrstuvwxyz123456789",
          "accessory": "Meross" <You_Can_Remove_This.>
          }
          <Ends_here_from_above>
        ],
      "platform": "Meross"
      }
  ]
  ```
- Added Config for Refresh Rate.
  - default is 5 seconds and if updating to often can be set in the config.

## v4.0.1 (2020-03-12)

### Changed

- Fixes a bug that does not retrieve the status of an outlet device.

## v4.0.0 (2021-03-02)

### Major Changes

- Homebridge support has moved to v1.3.1
  - Homebridge v1.3.1 must be installed before updating to this version.
  - Support for the new onGet/onSet introduced in Homebridge v1.3.0.

### Changed

- Adding in MSL-320

## v3.5.0 (2021-02-13)

### Changed

- Add support for MSL-420 (#167), Thanks @123marvin123!
- Fixed MSS110-1 and MSS110-2 Type Error (#170), Thanks @MrJer!
- Adds support for MSS630 device (#196), Thanks @rcoletti116!

## v3.4.1 (2020-12-19)

### Changed

- Add option to change accessory `Firmware Revision` and `Serial Number`.
  - This fixes [#121](https://github.com/homebridge-plugins/homebridge-meross/issues/121) - `HomeKit showing as "Update Available"`.

## v3.4.0 (2020-11-19)

### Changed

- Add preliminary support for MSG200.
  - Minor changes to support channels with the garage door opener, has been tested with the MSG100 and MSG200.
  - The MSG100 uses channel 0, for the single door, but the MSG200 uses channels 1, 2, and 3.
  - FWIW, setting channel 0 on the MSG200 to open or closed appears to control all doors.

## v3.3.0 (2020-11-06)

### Changed

- Added basic support for MSL-100, MSL-120.

## v3.2.0 (2020-10-15)

### Changed

- Added support for the MSS530H.
  - You set an ChannelID 1, 2 or 3.
    - Channel 1 is the Top Outlet.
    - Channel 2 the bottom left.
    - Channel 3 the bottom right.

## v3.1.0 (2020-10-02)

### Changed

- Added brightness changing support to the MSS560 switch.

## v3.0.0 (2020-09-17)

### Changed

- Converted Project to Typescript.

## v2.3.1 (2020-07-21)

### Changed

- Change garage door status check interval to 5s.

## v2.3.0 (2020-06-22)

### Changed

- Get garage door status change notification by requesting status every 2s all the time. (#41) Thanks CocoaBob!

## v2.2.0 (2020-06-16)

### Changed

- Add support for garage door opening time parameter. (#36) Thanks CocoaBob!

## v2.1.0 (2020-04-13)

### Changed

- Changed Log to only display On & Off States.
- Compressed all other logging to debug.
  - To View This logging, turn on Homebridge Debug (-D) in Homebridge Settings of Config UI X.

## v2.0.0 (2020-05-27)

### Changed

- added Support for MSG-100 (Garage Door Opener).

## vIMPORTANT

### Homebridge v1.0.0

- Changed homebridge requirement to be v1.0.0 or higher.

## v1.1.0 (2020-04-13)

### Changed

- Update config.schema.json with specific models that are supported.
- Changed requirements for specific models on what fields are needed.
- Added helpful wiki links to repo

# IMPORTANT

### Change to Config Needed!

- We have replaced the `hardware revision` with `model`.
- We also changed the `deviceUrl` to only require the device IP Address.
- You will have to change your config to match the new config.schema.json layout.

## v1.0.4 (2020-04-13)

### Changed

- fix config.schema.json

## v1.0.3 (2020-04-13)

### Changed

- fix config.schema.json
- update engine dependencies

## v1.0.2 (2020-04-11)

### Changed

- remove devDependencies homebridge-config-ui-x and homebridge
- update engine dependencies

## v1.0.1 (2020-04-08)

### Changed

- Update devDependencies homebridge-config-ui-x and homebridge

## v1.0.0 (2020-04-06)

### Changed

- Update Readme

## v0.1.0 (2020-03-21)

### Changed

- Bump request from 2.88.0 to 2.88.2 [#8](https://github.com/homebridge-plugins/homebridge-meross/pull/8)

## v0.0.8 (2020-01-30)

### Changed

- Fixed config.schema.json

## v0.0.7 (2020-01-30)

### Changed

- Update dependencies

## v0.0.6 (2020-01-30)

### Changed

- Allowing for multiple devices.
