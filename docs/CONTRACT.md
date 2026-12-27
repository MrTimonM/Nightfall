# Nightfall internal contract

Read `Nightfall_Agent_Prompt.md` (the spec) and look at `Nightfall_ Milky Way Finder.png` (approved concept) too.
Target: Zepp OS API_LEVEL 4.2. Amazfit Active Max (round 480x480) and Bip 6 (rect 390x450).

## Hard rules
- Device code is ES modules, QuickJS. No DOM, no Node modules, no `Intl`, no `toLocaleString`, no local-time `Date` getters
  (only `Date.UTC`, `new Date(ms).getUTC*`, `Date.now()`). No optional native deps. Plain functions.
- `lib/astro`, `lib/time`, `lib/logic`, `lib/data` are PURE: no `@zos/*` imports. Relative imports always include `.js`
  so Node can run them directly.
- Pages are bundled separately: module variables are not shared across pages. Share through `lib/state/app-state.js`.
- Edit only the files you own. If another module is missing or wrong, tell its owner/lead in your report; do not edit it.
- Do not run `zeus`, the simulator, `npm install`, or git. The lead does that. Keep each command under a minute.
- Units: UTC milliseconds, degrees, longitude east-positive, azimuth clockwise from true north.
- Astronomical wording: never promise visibility.
- UI strings: plain English, short. Concept uses "Tonight", "Best viewing window", "Find core", "LIVE", "12° right",
  "Look up 32°", "Galactic core".

## Types
```
Site  = { id, name, lat, lon, source:'gps'|'manual'|'city'|'preset'|'demo', zone:Zone, fixUtc:number|null }
Zone  = { kind:'device', offsetMin } | { kind:'fixed', offsetMin } | { kind:'rule', stdMin, rule:'EU'|'US'|'AU'|'NZ'|'CL' , abbr? }
Night = { startUtc, endUtc, dateKey:'YYYY-MM-DD' }          // local noon -> next local noon; dateKey = evening date
Window= { startUtc, endUtc, peakUtc, peakAltDeg, moonFree:boolean, moonIllum:0..1, cloudPct:number|null }
NightResult = { night, reason:'ok'|'moonlit'|'cloudy'|'core_low'|'core_never_rises'|'no_darkness'|'no_overlap',
  window:Window|null, windows:Window[], dark:{startUtc,endUtc}|null, coreRiseUtc, coreSetUtc, maxCoreAltDeg,
  moon:{illum,phaseDeg,phaseName,riseUtc,setUtc,state:'normal'|'always_up'|'always_down'|'no_rise'|'no_set'},
  weatherUsed:boolean, why:string[] }   // why = short plain sentences explaining selection
CloudHour[] = [{ utc, cloudPct:number|null }]
```

## lib/astro/index.js  (owner: ASTRO)
```
SGR_A {raDeg,decDeg}
julianDate(utcMs)  lstDeg(utcMs, lonDeg)
equToHoriz(raDeg, decDeg, utcMs, site) -> {altDeg, azDeg, overhead}     // J2000 in, precessed to date
coreAt(utcMs, site) / sunAt(utcMs, site) -> {altDeg, azDeg, overhead}
moonAt(utcMs, site) -> {altDeg, azDeg, illum, phaseDeg, phaseName, waxing}  // topocentric altitude
makeSkyFrame(utcMs, site) -> number[9]   // row-major M; [east,north,up] = M * J2000 equatorial unit vector
galToEquVec(lDeg,bDeg) -> [x,y,z]
wrap360, wrap180, compassPoint(azDeg) -> 'southeast' style words
```
## lib/astro/night.js  (owner: ASTRO)
```
observingNight(utcMs, zone) -> Night ;  addNights(night, n, zone) -> Night
analyseNight(night, site, {clouds?:CloudHour[], minAltDeg=10, sunAltDeg=-18, fromUtc?}) -> NightResult   // sync, fast
tonight(nowUtc, site, opts) -> {result:NightResult, rolledOver:boolean}  // current night; if its windows already ended, next night
createWindowSearch(fromNight, site, {maxNights=400}) -> { step(nNights) -> {done, result:NightResult|null, searched}, cancel() }
nextCoreRise(utcMs, site, maxHours=48) -> utcMs|null
```
## lib/time/zones.js  (owner: DEVICE)
```
offsetMinAt(zone, utcMs) ; localParts(utcMs, zone) -> {y,mo,d,h,mi,s,dow(0=Sun),key}
localToUtc(y,mo,d,h,mi,zone) ; fmtTime(utcMs, zone, h12=false) -> '01:20' ; fmtDate(utcMs, zone) -> 'Tue 15 Jun'
zoneLabel(zone, utcMs) -> 'UTC+6'
```
## lib/logic/  
```
heading.js (DEVICE): turnErrorDeg(target, heading) (+ = right), createHeadingFilter() {push(deg,tMs)->deg, reset()},
   createAligner({enterDeg:5,exitDeg:10,dwellMs:600,cooldownMs:3000}) {update({errDeg,tMs,usable})->{aligned,pulse}, reset()}
declination.js (DEVICE): declinationDeg(lat, lon, utcMs) (WMM2025, + = east)
weather.js (DEVICE): parseForecast(json)->CloudHour[], isFresh(entry, nowUtc, site), cloudKey(site)
finder-model.js (FINDER): pure view-model for Live Finder
sky-chart.js (FINDER): projection, clipping, label placement
```
## lib/device/  (owner: DEVICE), every adapter tolerates missing hardware and never throws
```
compass.js  createCompass({onReading({headingDeg|null, calibrated, tMs})}) -> {start(), stop(), available}
location.js requestFix({timeoutMs, onFix({lat,lon,utc}), onFail(reason)}) -> {cancel()}
haptics.js  pulse() ; stopHaptics()
clock.js    nowUtc() ; deviceOffsetMin()
crown.js    onCrown(cb(steps:+1 forward|-1 back)) ; offCrown()
screen.js   keepAwake(ms) ; releaseAwake()
```
## lib/state/app-state.js  (owner: DEVICE)
```
getState() -> { site:Site|null, settings:{red,haptics,weatherConsent:null|true|false,compassRef:'auto'|'magnetic'|'true',h12}, demo:boolean }
saveSettings(patch) ; setSite(site) ; setDemo(on) ; clearCache()
context() -> { site, zone, demo, settings, nowUtc:()=>ms }     // demo => fixed Dhaka site, clock starts 2027-06-14T18:00Z (00:00 local 15 Jun) and ticks
getClouds(site, nowUtc) -> {hours:CloudHour[], fetchedUtc}|null ; putClouds(site, hours, fetchedUtc)
cached(key, producer)        // per-app-run memo in getApp globalData
PRESETS: Site[]              // three examples: Dhaka, Cox's Bazar, Sydney
recentSites() -> Site[], clearRecent()   // last five searched or typed places
```
## lib/state/weather-client.js (DEVICE): fetchClouds(pageThis, site, cb(err, {hours,fetchedUtc}))  // via ZML this.request; pages using it wrap in BasePage
## lib/data/sky.js  (owner: ASSETS), J2000 equatorial unit vectors, flat arrays
```
STARS   flat [x,y,z,mag, ...]   ~250 brightest   STAR_NAMES {index:name}
LINES   flat [i,j, ...] index pairs into STARS (own-drawn figures)
PLANE   flat [x,y,z, bright(0..1), halfWidthDeg, ...] galactic longitude 0..357 step 3
DUST    flat [x,y,z,shade(0..3), ...] ~350 granular band points, denser near the core, with dark rift gap
```
## lib/ui/kit.js: exists. Design width 480 for both shapes; use px() via kit helpers.

## Assets (owner: ASSETS). r = size below; s = size x 0.8125. Each also in red/ (pure red channel only)
```
icon 248 (r) / 124 (s)   sky_header 480x270 (Milky Way over layered mountains, fades to black at bottom, corners safe)
crescent 40   nav_small 34 (BLACK arrow for the lavender pill)
finder_ticks 480x250 (upper-arc ticks as concept)   finder_index 28x34 (top triangle)
arrow 200x200 (outlined lavender arrow pointing UP, for rotation about its centre)   target 72 (glowing 4-point star)
core_target 72 (gold star + lavender corner brackets)   fade_bottom 480x210 (transparent -> black)
glow_a 96, glow_b 64, glow_c 40 (soft Milky Way blobs with alpha, violet, violet-pink, warm)
ic_list ic_moon ic_pin ic_gear ic_red ic_demo ic_info ic_back 44 each
```
## Pages (params are JSON strings through router push; read in onInit)
```
TONIGHT owner: page/tonight more outlook moon location settings why
FINDER owner:  page/finder (no params)  page/preview  params {utc?:number}   // preview utc never leaks to finder
```
Every page: read context() in build(), theme(settings.red), visible DEMO label when demo, a visible route back to Tonight,
release timers/sensors/crown in onDestroy. Pages other than Tonight are reached with push(), native back is preserved.

## tools/harness (owner: HARNESS)
`node tools/harness/render.mjs <page> --shape r|s --scenario <name> [--params json] [--red] [--tap x,y] [--advance ms] --out file.png`
Mocks every `@zos/*` module and ZML, runs the real page code in Node and draws the widgets. These are development renders, not device captures.
