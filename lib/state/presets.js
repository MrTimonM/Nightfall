// A few example sites for a first look without a phone. Any other place comes from GPS, city search or
// typed coordinates. Coordinates are public places, to about 1 km.
const site = (id, name, lat, lon, zone) => ({ id, name, lat, lon, source: 'preset', zone, fixUtc: null })

export const PRESETS = [
  site('dhaka', 'Dhaka', 23.8103, 90.4125, { kind: 'fixed', offsetMin: 360 }),
  site('coxs-bazar', "Cox's Bazar", 21.4272, 92.0058, { kind: 'fixed', offsetMin: 360 }),
  site('sydney', 'Sydney', -33.8688, 151.2093, { kind: 'rule', stdMin: 600, rule: 'AU' }),
]
