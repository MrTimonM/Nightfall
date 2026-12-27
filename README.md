# Nightfall

A Milky Way finder for Zepp OS watches. It answers three questions: when the bright centre of the Milky Way can be looked for tonight, which way to face and how high to look, and how it moves over the next few hours.

Built for the 2026 Zepp OS Global Online Hackathon, Open Innovation category.

| Tonight | Live Finder | Sky Preview |
|---|---|---|
| ![Tonight](docs/captures/active-max-tonight.png) | ![Finder](docs/captures/active-max-facing-core.png) | ![Preview](docs/captures/active-max-preview.png) |

Captures named `active-max-*` come from the official Active Max simulator. Those named `bip6-render-*` are development renders, not device captures.

## Install on a watch

1. In the Zepp phone app, turn on Developer Mode: Profile > Settings > About, tap the logo about seven times.
2. Run `npm install`, then `zeus login` once, then `npm run preview:qr`. This uploads a preview package to Zepp and writes `dist/nightfall-qr.png`. The code is valid for seven days.
3. Scan it with the scanner in the Zepp app's Developer Mode.

For another model: `node tools/preview-qr.mjs "Amazfit Bip 6"`.

## Quick demo

Open the app, choose **Try demo**, then **Find core**, and turn the watch while it lies flat. Demo uses calculated sky positions for Dhaka on 15 June 2027 from 00:00, and a heading steered by the gyroscope (or by dragging). It is always labelled DEMO. Turn it off under More > Demo.

## Build and test

Tools used: Node 24, Python 3.12 with NumPy and Pillow (artwork only), Zeus CLI 1.9.3, ZML 0.0.43.

| Command | Purpose |
|---|---|
| `npm test` | All tests, offline |
| `npm run assets` | Regenerate every image and the star data |
| `npm run build` | Package for all supported watches |
| `zeus dev -t "Amazfit Active Max"` | Run in the simulator |
| `node tools/harness/render.mjs finder --shape r --scenario aligned --out x.png` | Render one page without a simulator |

Keep `@zeppos/zml` at 0.0.43. Version 0.0.50 contains a class field named `set`, which the QuickJS parser used by the simulator firmware rejects, so the app does not start.

API level 4.2. Targets: Amazfit Active Max (round, 480x480), checked in the simulator, and Amazfit Bip 6 (390x450), built and checked with development renders only.

`appId` in `app.json` is a random development ID in the range Zeus itself assigns. Replace it with the ID from the Zepp developer console before store submission.

## Permissions and privacy

| Permission | Why |
|---|---|
| `device:os.geolocation` | Your position, only when you ask for a GPS fix |
| `device:os.compass` | Live turn guidance, only while the finder is open |
| `device:os.gyroscope` | Steering the demo heading, only in Demo |
| `device:os.local_storage` | Saved place and settings |
| `data:os.device.info` | Screen size and shape |

The sky calculations need no phone or internet. Cloud forecasts are off until you turn them on. Then the position, rounded to 0.1 degree, goes through the phone to Open-Meteo. City search sends only the name you type, when you search; typed coordinates stay on the watch. There are no accounts or analytics. More > Settings > Clear cache removes stored forecasts.

Weather data and city search by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0); place data by [GeoNames](https://www.geonames.org/). Its free service is for non-commercial use.

## Layout

`lib/astro`, `lib/time`, `lib/logic`: pure calculations. `lib/device`: sensors. `lib/state`: settings and cache. `lib/ui`, `page`: screens. `app-side`: phone-side weather and city search. `tools`: artwork, fixtures, renderer, QR. `test`: tests.

More: [astronomy notes](docs/ASTRONOMY.md), [licences](docs/LICENSES.md), [demo script and store text](docs/DEMO.md), [watch checklist](docs/HARDWARE_CHECKLIST.md).
