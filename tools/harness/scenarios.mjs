// Test situations. setup() changes saved state only through the public functions of lib/state/app-state.js.
const D = Math.PI / 180
const H = 3600000
const DHAKA = { id: 'dhaka', name: 'Dhaka', lat: 23.8103, lon: 90.4125, source: 'preset', zone: { kind: 'fixed', offsetMin: 360 }, fixUtc: null }

/** Azimuth/altitude of the galactic centre, independent of the app's own astronomy. */
export function coreAzAlt(utc, lat, lon) {
  const d = utc / 86400000 + 2440587.5 - 2451545
  const cy = d / 36525
  // Low-precision precession of RA 266.417, Dec -29.008 (J2000).
  const ra = 266.417 + (3.0749 + 1.3362 * Math.sin(266.417 * D) * Math.tan(-29.008 * D)) * 15 * cy * (100 / 3600)
  const dec = (-29.008 + 20.043 * Math.cos(266.417 * D) * cy * (100 / 3600)) * D
  const h = (280.46062 + 360.98564737 * d + lon - ra) * D
  const la = lat * D
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h))
  const az = Math.atan2(-Math.cos(dec) * Math.sin(h), Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.sin(la) * Math.cos(h))
  return { az: ((az / D) % 360 + 360) % 360, alt: alt / D }
}

const preset = (re, fallback) => (st) => {
  const p = (st.PRESETS || []).find((x) => re.test(x.name) || re.test(x.id))
  st.setSite(p || fallback)
}
const dhaka = preset(/dhaka/i, DHAKA)
const summer = Date.UTC(2027, 5, 14, 18)
const base = { now: summer, offsetMin: 360, setup: dhaka, compass: 'ok', heading: 133, gps: 'ok', settle: 1500 }

export const SCENARIOS = {
  demo: { ...base, now: Date.UTC(2026, 11, 28, 9), setup: (st) => st.setDemo(true) },
  'dhaka-summer': base,
  'dhaka-evening': { ...base, now: Date.UTC(2027, 5, 14, 13) },
  'dhaka-winter': { ...base, now: Date.UTC(2026, 11, 28, 18) },
  aligned: { ...base, settle: 3000, heading: () => coreAzAlt(summer, DHAKA.lat, DHAKA.lon).az },
  uncalibrated: { ...base, compass: 'uncalibrated', settle: 3000, heading: () => coreAzAlt(summer, DHAKA.lat, DHAKA.lon).az },
  'no-compass': { ...base, compass: 'none', settle: 3000 },
  // Change events stop after one second. The frozen sensor only shows the target much later, so any pulse is a stale one.
  stale: { ...base, compass: 'stale', settle: 15000, heading: (ms) => (ms < 11500 ? 133 : coreAzAlt(summer, DHAKA.lat, DHAKA.lon).az) },
  'tromso-june': { ...base, now: Date.UTC(2027, 5, 20, 20), offsetMin: 120, setup: preset(/troms/i, { ...DHAKA, id: 'tromso', name: 'Tromsø', lat: 69.6492, lon: 18.9553, zone: { kind: 'rule', stdMin: 60, rule: 'EU' } }) },
  sydney: { ...base, now: Date.UTC(2027, 5, 14, 12), offsetMin: 600, setup: preset(/sydney/i, { ...DHAKA, id: 'sydney', name: 'Sydney', lat: -33.8688, lon: 151.2093, zone: { kind: 'rule', stdMin: 600, rule: 'AU' } }) },
  flagstaff: { ...base, now: Date.UTC(2027, 5, 15, 6), offsetMin: -420, setup: preset(/flagstaff/i, { ...DHAKA, id: 'flagstaff', name: 'Flagstaff', lat: 35.1983, lon: -111.6513, zone: { kind: 'fixed', offsetMin: -420 } }) },
  'no-site': { ...base, setup: null, gps: 'timeout' },
  cloudy: {
    ...base,
    now: Date.UTC(2027, 5, 14, 13),
    setup(st, s) {
      dhaka(st)
      st.saveSettings({ weatherConsent: true })
      const from = Math.floor(s.now / H) * H - 12 * H
      const hours = Array.from({ length: 24 * 7 }, (_, i) => ({ utc: from + i * H, cloudPct: 96 }))
      st.putClouds(st.getState().site, hours, s.now - H / 2)
    },
  },
  // Local noon in late December: the core is up, but so is the Sun.
  daylight: { ...base, now: Date.UTC(2026, 11, 28, 6) },
}

export function scenario(name) {
  const sc = SCENARIOS[name]
  if (!sc) throw new Error(`Unknown scenario "${name}". Known: ${Object.keys(SCENARIOS).join(', ')}`)
  return { name, ...sc }
}
