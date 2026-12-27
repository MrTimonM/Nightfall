# Astronomy in Nightfall

Nightfall computes everything about the sky on the watch, with no network and no astronomy library. This page
says how, how well it matches independent references, and which rules pick a viewing window.

Code: `lib/astro/ephem.js` (series and rotations), `lib/astro/index.js` (positions), `lib/astro/night.js`
(nights and windows). All of it is pure JavaScript and runs unchanged in Node.

## Conventions

| Quantity | Convention |
|---|---|
| Time | UTC milliseconds. UT1 is taken as UTC (under 0.9 s, at most 0.004°). TT = UTC + 69.184 s |
| Longitude, latitude | East and north positive, WGS84 geodetic, sea level |
| Azimuth | Clockwise from true north, 0 to 360 |
| Altitude | Geometric angle above the ideal horizon. No refraction, terrain or observer height |
| Catalogue frame | J2000 / ICRS (the two differ by about 0.02 arcsec, ignored) |
| Frame of date | Mean equator and equinox of date, with mean sidereal time. Nutation is left out of both |
| Overhead | Altitude of 85° or more. The bearing is still returned, but callers should show "Overhead" |
| Date range | Checked for 2026 to 2030. The series degrade slowly outside that range |

Refraction lifts objects by about 0.1° at 10° altitude and about 0.5° at the horizon. Real core rise is therefore
a few minutes earlier than the geometric rise shown. Hills and buildings matter far more.

## Sources

- **Galactic centre.** Sagittarius A*, RA 17h45m40.04s, Dec −29°00′28.1″ (Reid and Brunthaler 2004), used as
  266.4168°, −29.0078°. The bright region people look for is several degrees wide.
- **Sidereal time.** IAU 1982 mean sidereal time polynomial.
- **Precession.** IAU 1976 angles, J2000 to date, as one rotation matrix reused for a day.
- **Galactic plane.** The IAU galactic system as the rotation matrix in the Hipparcos catalogue (ESA 1997, vol. 1).
- **Sun.** Meeus, *Astronomical Algorithms*, chapter 25, low-accuracy method with constant aberration.
- **Moon.** Meeus, chapter 47, the largest 23 longitude and distance terms and 13 latitude terms. Altitude is
  topocentric: the observer's place on the WGS84 ellipsoid is subtracted (this shifts the Moon by up to 1°).
- **Moon phase.** Geocentric. `phaseDeg` is the Moon's ecliptic longitude minus the Sun's. The four principal names
  apply within 6.1°, about half a day either side.

## Speed

Sun and Moon move slowly against the stars. For one night the Sun is computed 3 times and the Moon 5 times, and
parabolas fill the gaps (error under 0.0001° for the Sun and 0.002° for the Moon). Each 10-minute sample then costs one
rotation. A crossing found between two samples is refined by bisection to under 20 seconds. The core is fixed
among the stars, so its crossings have a direct formula and need no sampling.

One full night takes about 0.1 ms in Node on the development PC. It has not been timed on a watch.

## Measured accuracy

Primary reference: Skyfield 1.55 with the JPL DE421 ephemeris. Second reference: astropy 8.0.3. Both use apparent
places with refraction off. The tests cover 14 sites from 78° N to 78° S and random instants from 2026 to 2030.

| Quantity | Samples | Largest error | Target |
|---|---|---|---|
| Core altitude | 840 | 0.006° | 0.5° |
| Core azimuth, below 85° altitude | 840 | 0.041° | 0.5° |
| Sun altitude | 840 | 0.010° | 1° |
| Moon altitude | 840 | 0.029° | 1° |
| Moon illuminated fraction | 840 | 0.0003 | none set |
| Start and end of darkness | 514 nights | 0.30 min | 5 min |
| Core rise and set | 514 nights | 0.05 min | 5 min |
| Moonrise and moonset | 514 nights | 0.32 min | 5 min |
| Chosen window start and end | 307 windows | 0.30 min | 5 min |

Against astropy (70 samples) the largest errors were 0.008° for the core, 0.008° for the Sun and 0.017° for the
Moon, all in altitude.

Twelve of the 2,568 crossings were *grazing*: the object crossed its limit slower than 0.02° per minute, as happens near the
poles. A tiny altitude error then becomes a large time error, so those are required to agree within 0.1° of
altitude instead of 5 minutes. All do.

These figures describe the software. The error of the watch compass is separate and much larger.

### Reproducing it

```
node --test "test/astro*.test.mjs" "test/night*.test.mjs"      # offline, uses the saved fixtures
python tools/make_fixtures.py --eph <folder for de421.bsp>     # rebuilds them; needs skyfield, astropy, tzdata
```

The generator shares no code with the app. Night boundaries in the fixtures come from the tz database, so they also
check the app's own daylight-saving rules.

## Viewing rules

**Observing night.** Local noon to the next local noon at the site, named after the evening. It lasts 23 or 25 hours
when clocks change. Before noon the app is still in the night of the previous evening.

**Eligible time.** The Sun's centre is at or below −18° (astronomical darkness) and the core is at least 10° up. The
10° limit is a product choice that avoids haze and obstacles near the horizon. Stretches under 10 minutes are dropped.

**Moon.** The Moon counts as down when its centre is below −0.833°, the usual rise and set convention. Each eligible
stretch is cut into Moon-free and moonlit parts. A Moon-free part needs at least 10 minutes; without one, the
whole stretch is kept and marked moonlit. A bright Moon below the horizon has no effect.

**Ranking.** In this order:

1. Windows with at least 10 minutes left come first (matters only while a night is in progress).
2. Moon-free before moonlit.
3. Longer time left, compared in whole minutes.
4. Higher peak altitude of the core inside the window.
5. Earlier start.

**Cloud.** Cloud can then replace the first window by another one, only if all of these hold: both forecasts are known,
both windows are Moon-free or both moonlit, the other window is at most 30 minutes shorter, and its cloud is
at least 10 percentage points lower. Among several, the least cloudy wins, then the higher ranked. Cloud never beats the Moon rule.

Window cloud is the time-weighted mean of the hourly values. Missing or invalid hours are left out and never count as
clear. If less than half the window is covered, its cloud is unknown (`null`).

**Reason.** `cloudy` when the chosen window averages 70% cloud or more, otherwise `moonlit` or `ok`. The times stay
the same, because forecasts change and the geometry does not. With no window, the first that applies:
`no_darkness`, `core_never_rises`, `core_low` (peaks under 10°), `no_overlap`.

**During the night.** Windows that have ended are dropped and the time left is ranked, but start times are not moved
to "now". The app rolls to the next night once the last window has ended. With no window it rolls when darkness ends, or
at 06:00 local if there was no darkness.

**Search.** Looks night by night in small batches, up to 400 nights, and can be cancelled. It stops at once where the core
never reaches the altitude limit (north of about 51° N with the 10° limit).

## Limitations

- A window means the geometry is good. It does not mean the Milky Way will be seen. Haze, terrain,
  light pollution and eyesight are not modelled, and the app shows no visibility score.
- A spell of darkness, Moon-up or Moon-down shorter than 10 minutes can fall between samples. This only
  happens in grazing cases near the poles.
- Moon brightness and its distance from the core do not affect the ranking. A thin crescent counts as moonlight,
  and its illumination is shown so the user can judge.
- Moon illumination for a night is taken at the middle of the night.
- Core rise and set are the first of each inside the night. A set can come before the rise.
- Zone rules follow current law. If a country changes its clocks, local times will be wrong until an update.
