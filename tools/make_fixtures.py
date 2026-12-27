"""Reference values for the astronomy tests.

Writes test/fixtures/astro-positions.json and test/fixtures/astro-nights.json.
Nothing here shares code with lib/astro.

  python tools/make_fixtures.py --eph DIR      (DIR holds or receives de421.bsp)

Needs skyfield, astropy, numpy and tz data (tzdata package on Windows).

Conventions
  time scale   input instants are UTC; Skyfield converts to TT/TDB/UT1 with its built-in tables
  altitude     apparent place, GEOMETRIC: no refraction, WGS84 geodetic latitude, sea level
  azimuth      clockwise from true north
  Moon         topocentric centre; rise and set at centre altitude -0.833 deg
  Sun          centre; darkness at or below -18 deg
"""
import argparse
import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
from skyfield.api import Loader, Star, wgs84
from skyfield import almanac

SGR_A = (266.4168, -29.0078)
OUT = Path(__file__).resolve().parent.parent / "test" / "fixtures"

# id, lat, lon, tz database name, zone as the app describes it
SITES = [
    ("dhaka", 23.8103, 90.4125, "Asia/Dhaka", {"kind": "fixed", "offsetMin": 360}),
    ("sydney", -33.8688, 151.2093, "Australia/Sydney", {"kind": "rule", "stdMin": 600, "rule": "AU"}),
    ("tromso", 69.6492, 18.9553, "Europe/Oslo", {"kind": "rule", "stdMin": 60, "rule": "EU"}),
    ("lapalma", 28.7606, -17.8816, "Atlantic/Canary", {"kind": "rule", "stdMin": 0, "rule": "EU"}),
    ("flagstaff", 35.1983, -111.6513, "America/Phoenix", {"kind": "fixed", "offsetMin": -420}),
    ("denver", 39.7392, -104.9903, "America/Denver", {"kind": "rule", "stdMin": -420, "rule": "US"}),
    ("atacama", -22.9087, -68.1997, "America/Santiago", {"kind": "rule", "stdMin": -240, "rule": "CL"}),
    ("auckland", -36.8509, 174.7645, "Pacific/Auckland", {"kind": "rule", "stdMin": 720, "rule": "NZ"}),
    ("london", 51.5074, -0.1278, "Europe/London", {"kind": "rule", "stdMin": 0, "rule": "EU"}),
    ("quito", -0.1807, -78.4678, "America/Guayaquil", {"kind": "fixed", "offsetMin": -300}),
    ("kiritimati", 1.8721, -157.4278, "Pacific/Kiritimati", {"kind": "fixed", "offsetMin": 840}),
    ("pagopago", -14.2756, -170.7020, "Pacific/Pago_Pago", {"kind": "fixed", "offsetMin": -660}),
    ("longyearbyen", 78.2232, 15.6267, "Arctic/Longyearbyen", {"kind": "rule", "stdMin": 60, "rule": "EU"}),
    ("mcmurdo", -77.8419, 166.6863, "Antarctica/McMurdo", {"kind": "rule", "stdMin": 720, "rule": "NZ"}),
]
# Evenings every site is tested on: solstices, equinoxes, leap day, new year, DST changes.
COMMON = [
    "2026-03-20", "2026-06-21", "2026-12-31", "2027-06-14", "2027-06-15", "2027-12-21", "2028-02-28",
    "2028-02-29", "2028-08-20", "2029-07-10", "2030-06-21", "2030-12-31",
]
DST = {
    "sydney": ["2027-04-03", "2027-10-02"], "auckland": ["2027-04-03", "2027-09-25"],
    "lapalma": ["2027-03-27", "2027-10-30"], "london": ["2027-03-27", "2027-10-30"],
    "tromso": ["2027-03-27", "2027-10-30"], "denver": ["2027-03-13", "2027-11-06"],
    "atacama": ["2027-04-03", "2027-09-04"],
}


def ms(dt):
    return int(round(dt.timestamp() * 1000))


def r(x, n=4):
    return round(float(x), n)


class Ref:
    def __init__(self, eph_dir):
        load = Loader(eph_dir)
        self.ts = load.timescale(builtin=True)
        self.eph = load("de421.bsp")
        self.earth = self.eph["earth"]
        self.core = Star(ra_hours=SGR_A[0] / 15, dec_degrees=SGR_A[1])

    def time(self, utc_ms):
        # Go through calendar dates. Counting seconds from 1970 in ts.utc() would also count the
        # 27 leap seconds since then, which POSIX and JavaScript time leave out.
        one = np.ndim(utc_ms) == 0
        dts = [datetime.fromtimestamp(int(u) / 1000, timezone.utc) for u in np.atleast_1d(utc_ms)]
        return self.ts.from_datetime(dts[0]) if one else self.ts.from_datetimes(dts)

    def altaz(self, body, lat, lon, t):
        obs = self.earth + wgs84.latlon(lat, lon)
        alt, az, _ = obs.at(t).observe(body).apparent().altaz()
        return alt.degrees, az.degrees


def positions(ref, rng):
    rows, stars = [], []
    lo, hi = datetime(2026, 1, 1, tzinfo=timezone.utc), datetime(2031, 1, 1, tzinfo=timezone.utc)
    span = int((hi - lo).total_seconds())
    for sid, lat, lon, tz, _ in SITES:
        utc = [ms(lo + timedelta(seconds=rng.randrange(span))) for _ in range(60)]
        if sid == "dhaka":
            utc[0] = ms(datetime(2027, 6, 15, tzinfo=ZoneInfo(tz)))
            utc[1] = ms(datetime(2027, 12, 22, tzinfo=ZoneInfo(tz)))
        t = ref.time(utc)
        c, s, m = (ref.altaz(b, lat, lon, t) for b in (ref.core, ref.eph["sun"], ref.eph["moon"]))
        illum = almanac.fraction_illuminated(ref.eph, "moon", t)
        phase = almanac.moon_phase(ref.eph, t).degrees
        for i, u in enumerate(utc):
            rows.append([sid, u, r(c[0][i]), r(c[1][i]), r(s[0][i]), r(s[1][i]),
                         r(m[0][i]), r(m[1][i]), r(illum[i]), r(phase[i], 3)])
        for u in utc[:6]:
            ra, dec = rng.uniform(0, 360), rng.uniform(-88, 88)
            a, z = ref.altaz(Star(ra_hours=ra / 15, dec_degrees=dec), lat, lon, ref.time(u))
            stars.append([sid, u, r(ra), r(dec), r(a), r(z)])
    return rows, stars


def astropy_check(rows):
    """Second, separate reference: astropy with its built-in Sun and Moon series, pressure 0."""
    import astropy.units as un
    from astropy.coordinates import AltAz, EarthLocation, SkyCoord, get_body, get_sun
    from astropy.time import Time
    from astropy.utils import iers
    iers.conf.auto_download = False
    iers.conf.auto_max_age = None
    iers.conf.iers_degraded_accuracy = "warn"
    where = {s[0]: s for s in SITES}
    out = []
    for row in rows[::12]:
        _, lat, lon, _, _ = where[row[0]]
        loc = EarthLocation.from_geodetic(lon * un.deg, lat * un.deg, 0 * un.m)
        t = Time(row[1] / 1000.0, format="unix", scale="utc")
        frame = AltAz(obstime=t, location=loc, pressure=0 * un.hPa)
        core = SkyCoord(SGR_A[0] * un.deg, SGR_A[1] * un.deg, frame="icrs").transform_to(frame)
        sun = get_sun(t).transform_to(frame)
        moon = get_body("moon", t, loc).transform_to(frame)
        out.append([row[0], row[1], r(core.alt.deg), r(core.az.deg), r(sun.alt.deg), r(moon.alt.deg)])
    gal = []
    for l in range(0, 360, 24):
        for b in (-60, 0, 25):
            v = SkyCoord(l * un.deg, b * un.deg, frame="galactic").icrs.cartesian.xyz.value
            gal.append([l, b] + [r(x, 7) for x in v])
    return out, gal


def spans(x, y, start, end):
    """Stretches where y >= 0, with linear interpolation inside one-minute steps.
    Returns [start, end, slope at start, slope at end]; slope in deg/min, null at the night's edge."""
    out, cur = [], ([start, None] if y[0] >= 0 else None)
    for i in np.nonzero((y[:-1] >= 0) != (y[1:] >= 0))[0]:
        cross = int(round(x[i] + (x[i + 1] - x[i]) * y[i] / (y[i] - y[i + 1])))
        slope = r(abs(y[i + 1] - y[i]) / ((x[i + 1] - x[i]) / 60000), 5)
        if cur is None:
            cur = [cross, slope]
        else:
            out.append([cur[0], cross, cur[1], slope])
            cur = None
    if cur is not None:
        out.append([cur[0], end, cur[1], None])
    return out


def nights(ref, rng):
    out = []
    for sid, lat, lon, tz, _ in SITES:
        zone = ZoneInfo(tz)
        extra = [(datetime(2026, 1, 1) + timedelta(days=rng.randrange(1825))).strftime("%Y-%m-%d") for _ in range(24)]
        for key in sorted(set(COMMON + DST.get(sid, []) + extra)):
            day = datetime.strptime(key, "%Y-%m-%d")
            nxt = day + timedelta(days=1)
            start = ms(datetime(day.year, day.month, day.day, 12, tzinfo=zone))
            end = ms(datetime(nxt.year, nxt.month, nxt.day, 12, tzinfo=zone))
            x = np.arange(start, end + 1, 60000)
            t = ref.time(x)
            core = ref.altaz(ref.core, lat, lon, t)[0]
            sun = ref.altaz(ref.eph["sun"], lat, lon, t)[0]
            moon = ref.altaz(ref.eph["moon"], lat, lon, t)[0]
            out.append({
                "site": sid, "key": key, "start": start, "end": end,
                "dark": spans(x, -18 - sun, start, end),
                "high": spans(x, core - 10, start, end),
                "up": spans(x, core, start, end),
                "moonDown": spans(x, -0.833 - moon, start, end),
                "sunMin": r(sun.min()), "coreMax": r(core.max()),
                "moonMin": r(moon.min()), "moonMax": r(moon.max()),
            })
    return out


def dump(path, head, lists):
    """One record per line keeps the file small and the diffs readable."""
    parts = [json.dumps(k) + ": " + json.dumps(v) for k, v in head.items()]
    for k, rows in lists.items():
        body = ",\n".join(json.dumps(x, separators=(",", ":")) for x in rows)
        parts.append(json.dumps(k) + ": [\n" + body + "\n]")
    path.write_text("{\n" + ",\n".join(parts) + "\n}\n", encoding="utf-8", newline="\n")
    print(path, path.stat().st_size, "bytes")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--eph", required=True, help="folder for de421.bsp")
    ref = Ref(ap.parse_args().eph)
    rng = random.Random(20270615)
    import astropy
    import skyfield
    about = {
        "source": f"skyfield {skyfield.__version__} with JPL DE421; second reference astropy {astropy.__version__}",
        "conventions": "UTC ms; geometric altitude, no refraction; WGS84 sea level; azimuth from true north",
        "sites": {s[0]: {"lat": s[1], "lon": s[2], "zone": s[4]} for s in SITES},
    }
    OUT.mkdir(parents=True, exist_ok=True)
    rows, stars = positions(ref, rng)
    second, gal = astropy_check(rows)
    dump(OUT / "astro-positions.json", {
        **about,
        "columns": "site, utc, core alt, core az, sun alt, sun az, moon alt, moon az, moon illum, moon phase deg",
        "starColumns": "site, utc, J2000 ra, J2000 dec, alt, az",
        "astropyColumns": "site, utc, core alt, core az, sun alt, moon alt",
        "galacticColumns": "l, b, J2000 x, y, z",
    }, {"positions": rows, "stars": stars, "astropy": second, "galactic": gal})
    dump(OUT / "astro-nights.json", {
        **about,
        "spanColumns": "start, end, slope at start, slope at end (deg/min, null at the night's edge)",
    }, {"nights": nights(ref, rng)})


if __name__ == "__main__":
    main()
