"""Generates lib/data/sky.js from the committed star CSV. Called by tools/build_assets.py."""
import csv
import math
from collections import defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BRIGHTEST = 250
SEED = 20270615

# Not steady stars: Tycho's supernova remnant (HR 92) and the recurrent nova T CrB (HR 5958).
EXCLUDE = {92, 5958}

# Proper names for labels, keyed by Bright Star Catalogue (HR) number.
NAMES = {
    15: "Alpheratz", 424: "Polaris", 472: "Achernar", 936: "Algol", 1017: "Mirfak", 1457: "Aldebaran",
    1708: "Capella", 1713: "Rigel", 1790: "Bellatrix", 1791: "Elnath", 2061: "Betelgeuse", 2326: "Canopus",
    2491: "Sirius", 2618: "Adhara", 2891: "Castor", 2943: "Procyon", 2990: "Pollux", 3748: "Alphard",
    3982: "Regulus", 4301: "Dubhe", 4534: "Denebola", 4730: "Acrux", 4763: "Gacrux", 4853: "Mimosa",
    4905: "Alioth", 5056: "Spica", 5191: "Alkaid", 5267: "Hadar", 5340: "Arcturus", 5459: "Alpha Centauri",
    5793: "Alphecca", 6134: "Antares", 6527: "Shaula", 6556: "Rasalhague", 6879: "Kaus Australis",
    7001: "Vega", 7121: "Nunki", 7557: "Altair", 7790: "Peacock", 7924: "Deneb", 8425: "Alnair",
    8728: "Fomalhaut", 8781: "Markab",
}

# Our own simple stick figures, as chains of HR numbers (Bayer letters in the comments).
FIGURES = {
    "Scorpius": [[5984, 5953, 5944], [5953, 6084, 6134, 6165, 6241, 6247, 6271, 6380, 6553, 6615, 6580, 6527]],
    # bet del pi | del sig alp tau eps mu1 zet2 eta the iot1 kap lam
    "Sagittarius": [[6746, 6859, 6879, 6746], [6859, 6913, 7039, 6859], [7039, 7121, 7234, 7194, 7039], [7194, 6879]],
    # teapot: gam2 del eps | del lam phi | phi sig tau zet | zet eps
    "Crux": [[4730, 4763], [4853, 4656]],  # alp gam | bet del
    "Centaurus": [[5459, 5267, 5132, 5231, 5440], [5132, 4819, 4621]],  # alp bet (pointers) eps zet eta | gam del
    "Cygnus": [[7924, 7796, 7615, 7417], [7528, 7796, 7949, 8115]],  # alp gam eta bet1 | del gam eps zet
    "Lyra": [[7001, 7056, 7106, 7178, 7139, 7056]],  # alp zet1 bet gam del2
    "Aquila": [[7525, 7557, 7602], [7557, 7377, 7236], [7557, 7235]],  # gam alp bet | del lam | zet
    "Ursa Major": [[4660, 4301, 4295, 4554, 4660, 4905, 5054, 5191]],  # del alp bet gam del eps zet eta
    "Cassiopeia": [[21, 168, 264, 403, 542]],  # bet alp gam del eps
    "Orion": [[2061, 1790, 1852, 1713, 2004, 1948, 2061], [1948, 1903, 1852]],
    # alp gam del bet kap zet | zet eps del
    "Leo": [[3982, 3975, 4057, 4031, 3905, 3873], [4057, 4357, 4534, 4359, 3982], [4359, 4357]],
    # alp eta gam1 zet mu eps | gam1 del bet the alp | the del
    "Canis Major": [[2294, 2491, 2653, 2693, 2827], [2693, 2618]],  # bet alp omi2 del eta | eps
    "Gemini": [[2421, 2650, 2777, 2990, 2891, 2697, 2473, 2286, 2216]],  # gam zet del bet alp tau eps mu eta
    "Taurus": [[1910, 1457, 1346, 1373, 1409, 1791], [1346, 1239]],  # zet alp gam del1 eps bet | lam
    "Bootes": [[5340, 5506, 5681, 5602, 5435, 5429, 5340, 5235]],  # alp eps del bet gam rho alp eta
    "Pegasus": [[15, 8775, 8781, 39, 15], [8781, 8634, 8450, 8308]],  # square | alp zet the eps
    "Andromeda": [[15, 165, 337, 603]],  # alp del bet gam1
    "Auriga": [[1708, 2088, 2095, 1577, 1708]],  # alp bet the iot
}


def unit(ra, dec):
    r, d = math.radians(ra), math.radians(dec)
    return (math.cos(d) * math.cos(r), math.cos(d) * math.sin(r), math.sin(d))


def galactic_matrix():
    """Rows map galactic axes to J2000: v_equ = v_gal @ M. IAU 1958 system in its J2000 form:
    pole RA 192.85948, Dec +27.12825, longitude of the celestial pole 122.93192 (ESA SP-1200, 1.5.3)."""
    pole = np.array(unit(192.85948, 27.12825))
    ncp = np.array([0.0, 0.0, 1.0])
    toward = ncp - pole * pole[2]  # direction of l = 122.93192 on the galactic plane
    toward /= np.linalg.norm(toward)
    ahead = np.cross(pole, toward)
    a = math.radians(122.93192)
    x = math.cos(a) * toward - math.sin(a) * ahead
    return np.array([x, np.cross(pole, x), pole])


def gal_to_equ(l, b, m=galactic_matrix()):
    return np.array(unit(l, b)) @ m


def load_stars():
    """One entry per naked-eye point: brightest V for each HR number, close companions dropped."""
    by_hr = defaultdict(list)
    with (HERE / "bright_stars.csv").open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            by_hr[int(r["hr"])].append((float(r["vmag"]), float(r["ra_deg_j2000"]), float(r["dec_deg_j2000"])))
    stars = sorted((min(v), hr) for hr, v in by_hr.items() if hr not in EXCLUDE)
    kept, alias = [], {}
    limit = math.cos(math.radians(0.05))
    for (mag, ra, dec), hr in stars:
        v = unit(ra, dec)
        twin = next((k for k in kept if sum(a * b for a, b in zip(k[2], v)) > limit), None)
        if twin:
            alias[hr] = twin[1]
        else:
            kept.append((mag, hr, v))
            alias[hr] = hr
    return kept, alias


def density(l):
    """Illustrative star-cloud brightness along the plane (0..1); l in degrees."""
    d = (l + 180) % 360 - 180
    g = lambda c, w: math.exp(-(((d - c + 180) % 360 - 180) / w) ** 2)
    return min(1.0, 0.16 + 0.84 * g(0, 26) + 0.30 * g(28, 16) + 0.34 * g(76, 20) + 0.36 * g(-73, 24) + 0.22 * g(-32, 16))


def half_width(l):
    d = (l + 180) % 360 - 180
    return 5.0 + 8.0 * math.exp(-((d / 24) ** 2)) + 2.0 * math.exp(-(((abs(d) - 75) / 25) ** 2))


def rift(l):
    """Dark Great Rift: (centre latitude, half width) or None. Runs from the core to Cygnus, north of the plane."""
    d = (l + 180) % 360 - 180
    if not -22 < d < 82:
        return None
    t = max(0.0, d) / 82
    return 1.2 + 2.6 * t, 1.9 * math.sin(math.pi * min(1, (d + 22) / 104)) ** 0.5


def make_dust(rng, n=350):
    out = []
    while len(out) < n:
        # clumps of a few grains read as star clouds rather than even noise
        l0 = rng.uniform(-180, 180)
        if rng.random() > density(l0) ** 1.15:
            continue
        b0 = rng.normal(0, half_width(l0) * 0.55)
        for _ in range(int(rng.integers(1, 5))):
            l, b = l0 + rng.normal(0, 1.8), b0 + rng.normal(0, 1.2)
            lane = rift(l)
            if lane and abs(b - lane[0]) < lane[1]:
                continue
            if abs(b) > half_width(l) * 1.6 or len(out) == n:
                continue
            glow = density(l) * math.exp(-((b / (half_width(l) * 0.9)) ** 2)) + rng.normal(0, 0.10)
            out.append((l, b, int(np.clip(glow * 4.2, 0, 3))))
    return out


def js_array(values, digits, per_line):
    def num(v, d):
        s = f"{v:.{d}f}".rstrip("0").rstrip(".") if d else str(int(v))
        return "0" if s in ("-0", "") else s.replace("0.", ".", 1) if s.startswith(("0.", "-0.")) else s

    cells = [num(v, digits[i % len(digits)]) for i, v in enumerate(values)]
    return "[\n" + "".join("  " + ",".join(cells[i:i + per_line]) + ",\n" for i in range(0, len(cells), per_line)) + "]"


def build(target):
    kept, alias = load_stars()
    chosen = kept[:BRIGHTEST]
    need = {alias[h] for chains in FIGURES.values() for c in chains for h in c}
    have = {s[1] for s in chosen}
    chosen += [s for s in kept[BRIGHTEST:] if s[1] in need - have]
    index = {s[1]: i for i, s in enumerate(chosen)}

    stars = [v for mag, _, u in chosen for v in (*u, mag)]
    lines, seen = [], set()
    for chains in FIGURES.values():
        for c in chains:
            for a, b in zip(c, c[1:]):
                pair = (index[alias[a]], index[alias[b]])
                if frozenset(pair) not in seen:
                    seen.add(frozenset(pair))
                    lines += pair
    names = {index[alias[h]]: n for h, n in NAMES.items()}
    plane = [v for l in range(0, 360, 3) for v in (*gal_to_equ(l, 0), density(l), half_width(l))]
    dust = [v for l, b, s in make_dust(np.random.default_rng(SEED)) for v in (*gal_to_equ(l, b), s)]

    text = f"""// GENERATED by tools/build_assets.py. Do not edit by hand.
// All vectors are J2000 (ICRS) equatorial unit vectors: x -> RA 0h, y -> RA 6h, z -> north celestial pole.
//
// Stars: Wikidata (https://query.wikidata.org), CC0 1.0. Positions J2000.0, Johnson V magnitudes, chosen by
// Bright Star Catalogue (HR) number. Subset and script: tools/data/. Details: docs/LICENSES.md.
// STARS is sorted by magnitude: the {BRIGHTEST} brightest first, then fainter stars needed by LINES.

/** Flat [x,y,z,mag, ...] ({len(chosen)} stars) */
export const STARS = {js_array(stars, (4, 4, 4, 2), 16)}

/** Star index -> proper name */
export const STAR_NAMES = {{
{"".join(f"  {i}: '{n}',{chr(10)}" for i, n in sorted(names.items()))}}}

/** Flat [i,j, ...] index pairs into STARS ({len(lines) // 2} segments). Nightfall's own stick figures. */
export const LINES = {js_array(lines, (0,), 24)}

/**
 * Flat [x,y,z, bright(0..1), halfWidthDeg, ...]: galactic latitude 0, longitude 0..357 step 3.
 * The path is exact (IAU galactic system). Brightness and width are ILLUSTRATIVE, not photometry.
 */
export const PLANE = {js_array(plane, (4, 4, 4, 2, 1), 20)}

/**
 * Flat [x,y,z,shade, ...] ({len(dust) // 4} grains). shade 0 = faintest .. 3 = brightest star cloud.
 * ILLUSTRATIVE random grains (seed {SEED}) around the plane, denser near the core, with a dark rift gap.
 * They are not real stars.
 */
export const DUST = {js_array(dust, (4, 4, 4, 0), 24)}
"""
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8", newline="\n")
    return len(chosen), len(lines) // 2, len(dust) // 4, len(text)


if __name__ == "__main__":
    print(build(HERE.parents[1] / "lib" / "data" / "sky.js"))
