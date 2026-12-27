// Selectable example sites. Coordinates are public places, to about 1 km.
const fixed = (h) => ({ kind: 'fixed', offsetMin: h * 60 })
const rule = (r, h) => ({ kind: 'rule', stdMin: h * 60, rule: r })
const site = (id, name, lat, lon, zone) => ({ id, name, lat, lon, source: 'preset', zone, fixUtc: null })

export const PRESETS = [
  site('dhaka', 'Dhaka', 23.8103, 90.4125, fixed(6)),
  site('coxs-bazar', "Cox's Bazar", 21.4272, 92.0058, fixed(6)),
  site('hanle', 'Hanle, Ladakh', 32.7794, 78.9642, fixed(5.5)),
  site('wadi-rum', 'Wadi Rum', 29.5765, 35.4199, fixed(3)),
  site('tromso', 'Tromsø', 69.6492, 18.9553, rule('EU', 1)),
  site('la-palma', 'La Palma', 28.76, -17.88, rule('EU', 0)),
  site('windhoek', 'Windhoek', -22.5609, 17.0658, fixed(2)),
  site('cherry-springs', 'Cherry Springs', 41.6628, -77.8164, rule('US', -5)),
  site('flagstaff', 'Flagstaff', 35.1983, -111.6513, fixed(-7)), // Arizona has no summer time
  site('death-valley', 'Death Valley', 36.457, -116.8656, rule('US', -8)),
  site('mauna-kea', 'Mauna Kea', 19.8207, -155.4681, fixed(-10)),
  site('atacama', 'Atacama', -22.9087, -68.1997, rule('CL', -4)), // San Pedro de Atacama
  site('uluru', 'Uluru', -25.3444, 131.0369, fixed(9.5)), // Northern Territory has no summer time
  site('sydney', 'Sydney', -33.8688, 151.2093, rule('AU', 10)),
  site('tekapo', 'Lake Tekapo', -44.0047, 170.4771, rule('NZ', 12)),
]
