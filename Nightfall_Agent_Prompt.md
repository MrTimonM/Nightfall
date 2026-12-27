# Nightfall — Build a Milky Way finder for Zepp OS

## Your assignment

Act as the lead Zepp OS engineer, astronomy developer and wearable interface designer. Implement **Nightfall**, a working smartwatch mini program for the 2026 Zepp OS Global Online Hackathon, in the Open Innovation category. Work directly in the repository. Produce runnable source, assets, tests and setup documentation. A design proposal or browser mockup alone is insufficient.

Nightfall should answer three questions in seconds.

1. When can I look for the bright centre of the Milky Way tonight?
2. Which way should I face, and how far above the horizon should I look?
3. How will the Milky Way move across the sky over the next few hours?

The signature interaction is simple. The user taps **Find core**, turns until the watch gives a short pulse, then looks up by the displayed angle. Make the app equally useful for beginners and photographers. Use clear English. Never imply that a mathematically favourable position guarantees naked-eye visibility.

## Start working immediately

- Inspect the repository, project instructions, installed SDK, project configuration, available simulator profiles and any supplied Nightfall artwork. Preserve unrelated changes. Reuse a working Zepp project where possible. Otherwise scaffold a minimal official Zepp OS JavaScript mini program using a compatible starter.
- Verify the current SDK documentation before choosing APIs. Record the SDK, CLI, target API level, permissions and tested profiles. The owner has not specified a watch. Start with one supported round Amazfit simulator profile and one rectangular profile, with a touch-only navigation path. Do not assume a specific watch or digital crown.
- Build a complete offline path first. Then add connected and secondary features. Keep moving through implementation, build, testing and fixes without waiting for routine design approvals. If an SDK, physical device or credential is missing, finish all independent work, provide exact remaining steps and distinguish unverified behaviour.
- Keep account actions, public deployment, store publication and hackathon submission for the owner. Never invent app IDs, signing keys or submission status.

## 1. Product scope and implementation order

| Stage | Implement | Exit condition |
|---|---|---|
| A | Pure astronomy functions, location and time inputs, reproducible reference tests | A known observing site produces verified sky positions and windows without internet |
| B | Native Tonight, Live Finder and Sky Preview screens with working navigation | A simulator user completes the whole flow with controlled heading input |
| C | GPS, compass, haptics, manual fallback and lifecycle | Real sensors can replace simulator inputs without changing astronomy or UI logic |
| D | Seven-night outlook, Moon detail, night mode, optional weather and caching | Core calculations still work in airplane mode |
| E | Adaptation, performance checks, screenshots, build package and handoff | Every claimed result has evidence or an explicit testing gap |

Finish stages A–E before adding extras. If time remains, prioritise a dark-site comparison using licensed sky-brightness data, then a photography exposure helper and a sourced meteor calendar. Keep unfinished options out of the production UI.

## 2. Visual brief

Match the approved Nightfall concept if an image is supplied. The following specification stands alone. The concept board shows three circular watches side by side. Each watch represents a separate full-screen view in the app. Never embed the board, a device bezel or a static screenshot as the interface.

**Identity.** Use a simple lavender crescent with a four-point star in its opening. Use the spelling Nightfall throughout. Create original app icons at the sizes required by each target. The user should land directly on Tonight.

| Element | Colour | Use |
|---|---|---|
| AMOLED background | #000000 | Main surface |
| Midnight navy | #090C1B | Sky depth |
| Soft lavender | #BFA6FF | Main button, compass arrow and selected time |
| White | #F7F6FF | Primary times, angles and headings |
| Muted lilac | #C2BBD9 | Supporting information |
| Mint | #91F1C6 | Verified live sensor status |
| Warm gold | #FFD49A | Galactic centre marker |
| Night red | #E04A43 | Dim red-only palette on black |

Use a clean sans-serif typeface with legible numbers. On a nominal 480-pixel round canvas, start around 52–62 px for the primary number, 30–34 px for actions and 24–28 px for secondary text. Scale by actual device dimensions and measure rendered strings. Maintain generous touch targets. Respect the narrower top and bottom chords of a round screen. On rectangular displays use available width and rounded corners. Preserve circular geometry for the compass and sky.

Prefer a single dominant number or action per screen. Use sparse stars, delicate lines and restrained transitions. Avoid dense cards, excessive glow, tiny legend text, unnecessary gradients and continuous decorative animation. Use text or shape as well as colour for state changes.

## 3. Build these screens

### Tonight

- Top centre shows a small crescent and **Tonight**. Below it, show a narrow diagonal Milky Way dust lane above layered mountain silhouettes, fading into black. Use original lightweight artwork. This header is decorative.
- The largest text is a local time range such as **01:20–03:40**. Underneath, show **Best viewing window** when conditions are incorporated or **Dark-sky window** for astronomy alone. Make the observing date and site available with one tap. Clearly indicate times after midnight.
- Place a wide lavender **Find core** pill near the bottom, black text and small directional icon. Tap to open live guidance at the current instant. If the core is below the horizon, offer **Preview rise** or **Next window** instead.
- Show a useful reason when there is no window. Examples include **Core below horizon**, **No full darkness** and **Clouds likely**. Include a route to the next suitable date. A daylight launch must still show the upcoming night.
- Tap the time range to preview its midpoint. Swipe up or tap an explicit details control for the outlook, Moon, location and settings. Keep secondary information off the main artwork.

### Live Finder

- Use a black background, fine lavender compass ticks on the upper arc, a fixed index at twelve o'clock, and a small mint dot beside **LIVE** only when heading and position are usable. Clearly label manual, stale, approximate and simulated states.
- Use a large outlined arrow, a small glowing target and a short dotted arc showing the shortest turn. Below it show **12° right** in bold white and **Look up 32°** in lilac. Numbers are examples only. Offer absolute bearing and cardinal direction in detail view.
- First-use guidance should say **Hold flat. Point the top edge forward.** Use the watch's twelve o'clock edge as the reference after testing orientation. The elevation number is an instruction for the observer. Do not confuse it with measured wrist tilt.
- When heading settles within the alignment threshold, change to **Facing core**, pulse once if enabled and keep showing altitude. If elevation tracking is separately validated, distinguish full pointing alignment from horizontal alignment. Never buzz on unreliable data.
- When the core is below the horizon, stop guidance and show its next rise if one exists. If it is up in daylight, explain that the sky is too bright and offer a darker time. With no compass, display a static instruction such as **Face southeast · 145° true** and the altitude. Never animate a fabricated live bearing.

### Sky Preview

- Fill the screen with an interactive circular sky chart. Use a subtle granular Milky Way band, bright stars with magnitude-based sizing, restrained constellation segments, horizon labels and a warm target with four lavender corner brackets. Label it **Galactic core** when visible. Resolve label collisions and keep text inside the screen.
- Add a dark lower fade, large local time and a horizontal tick ruler with a lavender centre mark. Show the date when crossing midnight. Turn the crown or drag the ruler to advance in 10-minute steps. Include touch controls on devices without a crown. Let users reset with **Now**.
- Distinguish **Preview** from live time. Changing preview time must never change the clock used for Live Finder. Show a horizon indicator and next rise for a hidden core. Keep the above-horizon portion of the Milky Way visible even when its centre has set.
- Support a predictable chart orientation. For a sky map viewed looking upward, place north at the top and east on the left. Explain this in a short legend. Do not invert the compass turn instruction.

### Outlook, Moon and Settings

- **Outlook** presents seven local observing nights in a scrollable list, with date, preferred time, Moon impact and optional cloud forecast. Tap a night to open its preview. Clearly separate astronomical predictions from weather coverage.
- **Moon** shows phase, illuminated percentage, rise/set or relevant no-event state, and overlap with the viewing window. Draw the illuminated fraction consistently. Avoid implying exact local disc orientation unless calculated.
- **Settings** provides saved or manual location, refresh GPS, local time zone, haptics, weather consent, clear cached data and a persistent red night mode. Make the red toggle accessible quickly. Tint the sky, icons and text in red mode and avoid white transition flashes within app-controlled screens.
- Preserve native back behaviour. Provide a visible route back to Tonight. Prevent conflicts between horizontal page swipes and dragging the time ruler. Pause sensor subscriptions whenever the user leaves Live Finder.

## 4. Astronomy and observing logic

Build small, deterministic, device-independent functions. Use UTC instants internally, east-positive longitude, north-positive latitude and degrees at public boundaries. Document all units, coordinate frames, date range and accuracy assumptions. Convert degrees to radians explicitly for trigonometry. Keep local date parsing separate from physical calculations.

### Galactic centre and Milky Way band

1. Use Sagittarius A* as the reference for the galactic centre. A suitable approximate J2000/ICRS position is RA 266.4168°, Dec −29.0078°. Verify against a reliable astronomical reference and record it. The visible luminous region is extended.
2. Convert UTC to Julian date and calculate local sidereal time. Handle the distinction between catalogue epoch and date consistently. Use a tested coordinate transformation or a documented approximation with measured error. For a geometric equatorial-to-horizontal conversion, use the following relations with consistent angular units.

~~~text
H = local sidereal angle − right ascension
east  = −cos(dec) × sin(H)
north = sin(dec) × cos(lat) − cos(dec) × cos(H) × sin(lat)
up    = sin(dec) × sin(lat) + cos(dec) × cos(H) × cos(lat)
altitude = asin(clamp(up, −1, 1))
azimuth  = wrap360(degrees(atan2(east, north)))
~~~

3. Return azimuth clockwise from true north and altitude above the geometric horizon. At the zenith, bearing becomes indeterminate. Use **Overhead** instead of an unstable direction. State how refraction and terrain are handled.
4. Sample galactic longitude along latitude zero and convert through a documented Galactic-to-ICRS transformation, then into local horizontal coordinates. Precompute equatorial unit vectors during the asset build where possible. Clip segments at the horizon and handle wraparound without drawing lines across the chart. Render a soft band following this path. Its brightness is illustrative.
5. Bundle a compact, licensed bright-star subset with identifiers, positions and visual magnitudes. Document catalogue provenance, redistribution rights, epoch, preprocessing script and attribution. Use real positions for navigation. If line data cannot be licensed, omit constellation lines until a lawful source is available.
6. For the circular preview use a zenith-centred projection. With azimuth in radians and altitude in degrees, use r = R × (90 − altitude)/90 for visible objects. Set x = cx − r × sin(azimuth), y = cy − r × cos(azimuth). Verify the cardinal labels against known points.

### Sun, Moon and visibility

- Compute solar and lunar positions, Moon illumination and relevant events locally. Evaluate Astronomy Engine or suitably small tested routines. Check runtime support, licensing, bundle size and performance before importing a library. Use a desktop reference implementation for independent tests. Do not require a backend for the three primary screens.
- Define an observing night from local noon through the next local noon. Before noon, include any remaining useful window from the previous evening. Label tonight and upcoming dates unambiguously. Resolve daylight-saving transitions as local calendar boundaries. For a remote site, use its time zone or a clearly labelled manual offset. Never silently substitute the phone's zone for another site.
- Start with 10-minute samples, refine boundary crossings to about a minute and merge adjacent qualifying samples. Default astronomical eligibility requires the Sun at or below −18° and the galactic centre at least 10° above the horizon. The 10° cutoff is a product preference for avoiding low horizons. Show it in the explanation. Distinguish a low core from one that never rises.
- Among eligible intervals, prefer continuous stretches with the Moon below the horizon. If none exist, show the available dark interval with Moon illumination and a moonlight warning. When weather is present, prefer lower cloud cover among otherwise comparable windows. Rank by usable duration, then peak altitude for ties. Document the precise tie-breaks and show why a window was selected.
- Keep the astronomical interval available even in cloudy forecasts. Unknown cloud cover is never zero. Do not invent a visibility percentage, guarantee a sighting or treat a bright Moon below the horizon as active interference. Explain that terrain, haze and local lighting can obscure the view.
- For dates with no eligible interval, search ahead in small bounded batches for the next opportunity, with cancellation and an explicit search limit. Handle polar day, polar night, no moonrise or moonset, and latitudes where the core never clears the cutoff.

## 5. Hardware, communication and privacy

- Use official Zepp APIs for Geolocation, Compass, Accelerometer where useful, Vibrator, Canvas or equivalent drawing widgets, local storage, lifecycle and supported crown input. Verify module names and permission strings against the selected SDK. Keep hardware calls behind adapters. Avoid browser DOM, Node-only modules and unsupported APIs in device code.
- Request GPS only when needed. Stop after a fix or timeout. Offer last known position with a timestamp and manual latitude/longitude with range checks. Include Dhaka as a selectable example, never a silent replacement for the user's location.
- For the compass, check calibration, orientation, numeric range and whether readings reference true or magnetic north. Correct magnetic readings using a verified declination source or explicit manual correction when available. Do not apply declination twice. If the reference cannot be established, label the estimate and disable precision confirmation.
- Compute signed turn error as wrap360(targetAzimuth − trueHeading + 180) − 180. Positive means right. Smooth circular headings using unit vectors. Start with a ±5° entry band sustained for 600 ms, exit beyond ±10°, and a three-second vibration cooldown. Tune on hardware. Reset on stale input, loss of calibration or page exit.
- Keep the finder foreground-only. Release GPS, compass, accelerometer, vibration, timers and subscriptions on exit or suspension. Reacquire fresh readings on resume. The app must not depend on background accelerometer access.
- Astronomy stays usable offline. For optional weather, use the phone-side Zepp Side Service with messaging and HTTPS fetch. Request hourly cloud cover, with optional visibility and precipitation probability. Use UTC timestamps for joins. Consult current Open-Meteo usage terms, add attribution and avoid assuming that public distribution is covered by free non-commercial access.
- Ask before sharing coordinates for weather. Send only needed approximate coordinates, never continuous tracks. Cache by site and forecast time, display freshness and expire stale forecasts. Handle disconnected phone, invalid JSON, null values, location changes, timeouts and rate limits. Keep exact location out of logs. No embedded secrets, analytics or mandatory accounts.
- If adding night-light data, label satellite radiance as a proxy. Do not convert it directly into a Bortle class. Store data source, date, units and licence with each dataset.

## 6. Engineering and performance

Separate pure calculations, device adapters, UI pages, assets, optional Side Service, preprocessing tools and tests. Follow the actual project conventions. Keep production device code independent of development-only dependencies. Provide one reproducible command for generating compact assets and one command for running numerical tests.

Use a shared state model for selected site, observing night, real clock, preview instant, live sensor quality, forecast freshness and settings. Keep test input injection isolated. Cache sky vectors and nightly calculations. Invalidate the correct caches on time, site or date changes. Reuse drawing objects, redraw only changed content, throttle sensor-driven rendering and schedule longer calculations in small batches. Prioritise smooth input over decorative detail.

Measure launch time, package size, memory if available and responsiveness on named targets. Document bottlenecks and actual results. Never report simulator performance as a physical-watch measurement.

## 7. Verification and acceptance

Use independent reference values, for example a separate Python Astropy or Skyfield test harness with documented ephemeris, time scale and refraction settings. Save reproducible numeric fixtures so normal tests run offline. If the production implementation uses the same library, choose another reference. Compare like-for-like quantities.

| Check | Expected behaviour |
|---|---|
| Dhaka, Bangladesh, 23.8103 N, 90.4125 E, 2027-06-15 00:00 local | Core above the southern horizon. Verify exact values independently and test the chart against them |
| Dhaka at local midnight near the December solstice | Core below horizon. No false live alignment |
| Sydney and a longitude west of Greenwich | Correct hemispheres, local dates and direction signs |
| Tromsø near June solstice | No astronomical darkness. No invented interval |
| Heading 358°, target 2° and reverse | +4° right and −4° left without a long rotation |
| Heading oscillates around threshold | No repeated buzzing or rapid state flicker |
| GPS denied, stale heading, missing compass, offline phone | Honest manual or cached modes. No crash or hidden dependency |
| Midnight, leap day, daylight-saving change and date line | Correct date labels and time ordering |
| Scrub preview, then open finder | Live time restored and simulated data excluded |
| Round and rectangular screens, with and without crown | All primary actions reachable, no clipped labels |
| Repeatedly open, suspend and close finder | No accumulating listeners, background polling or stray vibrations |

Aim for geometric core altitude and azimuth errors within 0.5° away from the zenith, Sun and Moon altitude within 1°, and stable threshold crossings within five minutes of the reference under matching assumptions. Treat these as software targets. Report device-heading error separately. Test polar and grazing cases separately instead of forcing a tolerance near an undefined crossing. Fix failures or document exact limitations.

## 8. Demo and final handoff

Provide a clearly labelled **Demo** mode suitable for indoor judging. Use a fixed site and a verified favourable date with real calculated positions. Allow simulated heading with touch controls. Show the Demo label whenever inputs are simulated. Never mix simulated and live sensor readings. Make returning to live conditions obvious.

Prepare a 60-second demo.

1. Open Tonight and explain why the displayed interval was selected.
2. Tap Find core, turn toward the target and show alignment feedback.
3. Scrub through the night to show the Milky Way moving relative to the horizon.
4. Toggle red mode and show the app still calculating offline.
5. Finish by opening a night with poor conditions and explaining the reason.

Deliver the following in the repository.

- Complete buildable project, native pages, configuration, original assets, optional weather service and reproducible dependency versions.
- README with exact setup, build, test, simulator and physical-device instructions for the actual tools used. Include a quick-start demo, permission explanations and privacy controls.
- Astronomy notes with sources, coordinate conventions, error measurements, viewing rules and known limitations.
- Asset and library licences, required attributions, fixture generator and automated tests.
- Actual captures for both screen shapes when available, a hardware test checklist, demo script and concise store description. Identify conceptual renders separately.
- Installable package if supported by the available tooling. Explain any missing credentials or device-only steps without claiming an unperformed build.

End your response with what works, changed paths, commands run, test outcomes, known issues and the shortest way to launch the app. Do not stop after producing a plan. Begin implementation now.

## Reference links

Consult current versions and follow target-specific compatibility notes.

- [Zepp hackathon and judging criteria](https://developer.zepp.com/os/2026/global-online-hackathon)
- [Zepp OS developer documentation](https://docs.zepp.com/)
- [Geolocation](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Geolocation/) · [Compass](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Compass/) · [Accelerometer](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Accelerometer/) · [Vibrator](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Vibrator/)
- [App Service restrictions](https://docs.zepp.com/docs/guides/framework/device/app-service/) · [Messaging](https://docs.zepp.com/docs/reference/side-service-api/messaging/) · [Side Service fetch](https://docs.zepp.com/docs/reference/side-service-api/fetch/)
- [Astronomy Engine](https://github.com/cosinekitty/astronomy) · [Astropy coordinates](https://docs.astropy.org/en/stable/coordinates/) · [Skyfield](https://rhodesmill.org/skyfield/)
- [Open-Meteo forecast documentation](https://open-meteo.com/en/docs) · [NASA Black Marble](https://blackmarble.gsfc.nasa.gov/)
