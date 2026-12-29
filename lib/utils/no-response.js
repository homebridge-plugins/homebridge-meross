/** What the accessory shows and does. Its names and information stay readable. */
function characteristicsOf(hap, accessory) {
  const { AccessoryInformation } = hap.Service
  const { ConfiguredName, Name } = hap.Characteristic
  return accessory.services
    .filter(({ UUID }) => UUID !== AccessoryInformation.UUID)
    .flatMap(({ characteristics }) => characteristics)
    .filter(({ UUID }) => UUID !== Name.UUID && UUID !== ConfiguredName.UUID)
}

/**
 * Let a restored accessory say "No Response" until its device is set up. Before that
 * it only has the values of the last run: a garage door would say it is closed, and
 * HomeKit would accept a command that is never sent.
 */
export function showNoResponse(hap, accessory) {
  const refuse = () => {
    throw new hap.HapStatusError(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE)
  }
  for (const characteristic of characteristicsOf(hap, accessory)) {
    characteristic.onGet(refuse)
    characteristic.onSet(refuse)
  }
}

/** The device is there, and brings its own values and commands. */
export function endNoResponse(hap, accessory) {
  for (const characteristic of characteristicsOf(hap, accessory)) {
    characteristic.removeOnGet()
    characteristic.removeOnSet()
    characteristic.statusCode = hap.HAPStatus.SUCCESS
  }
}
