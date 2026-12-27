"""Nightfall asset build. One command, offline, deterministic:

    python tools/build_assets.py            # everything (sky.js + all images)
    python tools/build_assets.py icon arrow # only the named images

Needs Python 3.12, numpy and Pillow. Every picture is drawn from formulas in this file: signed
distance shapes and seeded procedural noise. No external art is read, cropped or traced.

Outputs   lib/data/sky.js
          assets/common.r/*.png  (design size, 480 wide)    assets/common.r/red/*.png
          assets/common.s/*.png  (x 0.8125, 390 wide)       assets/common.s/red/*.png
Red variants carry the picture in the red channel only; green and blue are exactly 0.
"""
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "data"))
import sky_data  # noqa: E402

SS = 4  # supersampling factor
SCALE_S = 0.8125
LAV = (0xBF, 0xA6, 0xFF)
WHITE = (0xF7, 0xF6, 0xFF)
GOLD = (0xFF, 0xD4, 0x9A)
VIOLET = (0x8C, 0x5C, 0xFF)
NIGHT_RED = (0xE0, 0x4A, 0x43)


def rgb(c):
    return np.array(c, dtype=np.float32) / 255


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- canvas

class Canvas:
    """Premultiplied RGBA layer stack in design units, rendered at SS x the output size."""

    def __init__(self, w, h, out_w, out_h, ss=SS):
        self.w, self.h, self.out = w, h, (out_w, out_h)
        nx, ny = out_w * ss, out_h * ss
        self.px = w / nx  # design units per subpixel
        x = (np.arange(nx, dtype=np.float32) + 0.5) * w / nx
        y = (np.arange(ny, dtype=np.float32) + 0.5) * h / ny
        self.x, self.y = np.meshgrid(x, y)
        self.col = np.zeros((ny, nx, 3), np.float32)
        self.a = np.zeros((ny, nx), np.float32)

    def over(self, color, alpha):
        c = color if isinstance(color, np.ndarray) else rgb(color)  # tuples are 0..255, arrays 0..1
        k = np.clip(alpha, 0, 1).astype(np.float32)
        self.col = c * k[..., None] + self.col * (1 - k[..., None])
        self.a = k + self.a * (1 - k)

    def cut(self, alpha):
        k = 1 - np.clip(alpha, 0, 1)
        self.col *= k[..., None]
        self.a = self.a * k

    def cover(self, sdf):
        return np.clip(0.5 - sdf / self.px, 0, 1)

    def shape(self, color, sdf, alpha=1.0):
        self.over(color, self.cover(sdf) * alpha)

    def image(self):
        ow, oh = self.out
        box = lambda m: m.reshape(oh, SS, ow, SS, -1).mean((1, 3))
        col, a = box(self.col), box(self.a[..., None])
        straight = np.where(a > 1e-4, col / np.maximum(a, 1e-4), 0)
        return np.concatenate([np.clip(straight, 0, 1), np.clip(a, 0, 1)], 2)


# ---------------------------------------------------------------- signed distances

def circle(c, cx, cy, r):
    return np.hypot(c.x - cx, c.y - cy) - r


def ring(c, cx, cy, r, w):
    return np.abs(circle(c, cx, cy, r)) - w / 2


def seg(c, x0, y0, x1, y1, w):
    """Line with round caps."""
    dx, dy = x1 - x0, y1 - y0
    t = np.clip(((c.x - x0) * dx + (c.y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(c.x - x0 - t * dx, c.y - y0 - t * dy) - w / 2


def path(c, pts, w):
    d = seg(c, *pts[0], *pts[1], w)
    for p, q in zip(pts[1:], pts[2:]):
        d = np.minimum(d, seg(c, *p, *q, w))
    return d


def bar(c, cx, cy, half_len, half_w, ang):
    """Square-ended bar; ang = direction of its length, radians."""
    ca, sa = np.cos(ang), np.sin(ang)
    u, v = (c.x - cx) * ca + (c.y - cy) * sa, -(c.x - cx) * sa + (c.y - cy) * ca
    return np.maximum(np.abs(u) - half_len, np.abs(v) - half_w)


def polygon(c, pts):
    d = np.full(c.x.shape, 1e9, np.float32)
    inside = np.zeros(c.x.shape, bool)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        d = np.minimum(d, seg(c, x0, y0, x1, y1, 0))
        if y0 != y1:
            hit = (c.y < y0) != (c.y < y1)
            inside ^= hit & (c.x < x0 + (c.y - y0) * (x1 - x0) / (y1 - y0))
    return np.where(inside, -d, d)


def star4(c, cx, cy, r, p=0.52):
    """Four-point star |x|^p + |y|^p = r^p, as an approximate distance."""
    x, y = np.abs(c.x - cx) + 1e-3, np.abs(c.y - cy) + 1e-3
    s = x ** p + y ** p
    f = s ** (1 / p)
    g = np.hypot(f / s * x ** (p - 1), f / s * y ** (p - 1))
    return (f - r) / np.maximum(g, 1)


def crescent_sdf(c, cx, cy, r):
    return np.maximum(circle(c, cx, cy, r), -circle(c, cx + 0.37 * r, cy - 0.30 * r, 0.87 * r))


# ---------------------------------------------------------------- noise

def value_noise(x, y, seed):
    rng = np.random.default_rng(seed)
    n = 256
    grid = rng.random((n, n), dtype=np.float32)
    ix, iy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = x - ix, y - iy
    fx, fy = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    a, b = grid[iy % n, ix % n], grid[iy % n, (ix + 1) % n]
    d, e = grid[(iy + 1) % n, ix % n], grid[(iy + 1) % n, (ix + 1) % n]
    return (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy


def fbm(x, y, seed, octaves=5, gain=0.5):
    """Fractal noise, about 0..1, mean 0.5."""
    total, amp, norm = 0, 1.0, 0
    for i in range(octaves):
        # rotate each octave so the lattice never shows
        ca, sa = np.cos(0.6 + i), np.sin(0.6 + i)
        total = total + amp * value_noise((x * ca - y * sa) * 2 ** i + 17.3 * i, (x * sa + y * ca) * 2 ** i + 9.1 * i, seed + i)
        norm += amp
        amp *= gain
    return total / norm


def ridge_line(x, seed, base, peaks, rough):
    """Mountain profile (y, smaller is higher) for design x: sharp main peaks plus fractal detail."""
    h = np.zeros_like(x)
    for cx, height, width in peaks:
        t = np.abs(x - cx) / width
        h = np.maximum(h, height * np.clip(1 - t, 0, 1) ** 1.15)
    n = np.zeros_like(x)
    amp, f = 1.0, 1 / 46
    for i in range(6):
        v = value_noise(x * f + 31.7 * i, np.full_like(x, 3.3 + i), seed + i)
        n += amp * (1 - np.abs(2 * v - 1))
        amp *= 0.5
        f *= 2.05
    return base - h - rough * (n - 0.9)


# ---------------------------------------------------------------- artwork

def nebula(x, y):
    """Sky gradient and Milky Way without stars. Returns (rgb image, star density 0..1)."""
    # band coordinates: u along the Milky Way (down to the right), v across it
    ang = np.radians(22.5)
    ox, oy = 290.0, 154.0  # brightest part
    ca, sa = np.cos(ang), np.sin(ang)
    u = (x - ox) * ca + (y - oy) * sa
    v = -(x - ox) * sa + (y - oy) * ca
    v = v + 0.00014 * u * u - 2  # slight bow
    wx, wy = fbm(u / 58, v / 44, 11, 4) - 0.5, fbm(u / 58, v / 44, 23, 4) - 0.5
    uu, vv = u + 34 * wx, v + 26 * wy

    # night sky: black at the top, deep blue above the horizon
    t = np.clip(y / 235, 0, 1)
    sky = np.zeros((*x.shape, 3), np.float32)
    for lo, hi, col in ((0.10, 0.62, (0.018, 0.022, 0.070)), (0.45, 1.0, (0.036, 0.052, 0.150)), (0.76, 1.0, (0.060, 0.082, 0.180))):
        sky += smooth(lo, hi, t)[..., None] * np.array(col, np.float32)

    # luminous band, broken into star clouds
    core = np.exp(-(((u - 4) / 88) ** 2))
    along = 0.46 + 0.54 * core + 0.14 * np.exp(-(((u + 170) / 70) ** 2))
    width = 25 + 13 * core
    clouds = fbm(uu / 30, vv / 20, 41, 5, 0.56)
    puffs = fbm(uu / 11, vv / 8.5, 57, 4, 0.62)
    grain = fbm(u / 2.6, v / 2.6, 211, 2, 0.6)
    halo = np.exp(-((vv / (width * 2.1)) ** 2)) * along
    body = np.exp(-((np.abs(vv) / width) ** 2.0)) * along
    body = body * smooth(0.22, 0.76, clouds) * (0.42 + 1.10 * smooth(0.28, 0.76, puffs))

    # dark dust: a ragged central rift with side patches
    lane_v = vv - 4 + 20 * (fbm(u / 52, u * 0 + 4.0, 71, 3) - 0.5)
    lane_w = 6 + 9 * fbm(u / 26, v / 50, 83, 3)
    ragged = smooth(0.30, 0.60, fbm(uu / 19, vv / 11, 97, 5, 0.58))
    rift = np.exp(-((lane_v / lane_w) ** 2)) * ragged
    patches = smooth(0.56, 0.76, fbm(uu / 25, vv / 13, 113, 5, 0.58)) * np.exp(-((vv / (width * 1.3)) ** 2))
    dust = np.clip(0.90 * rift + 0.72 * patches, 0, 0.94)

    lum = body * (1 - dust) * (0.62 + 0.76 * grain)
    pink = smooth(0.10, 0.55, lum) * (0.40 + 0.60 * np.exp(-((u / 130) ** 2)))
    warm = smooth(0.42, 0.95, lum) * core
    violet, rose, cream = (np.array(k, np.float32) for k in ((0.42, 0.36, 0.88), (0.90, 0.52, 0.76), (1.0, 0.80, 0.78)))
    tint = violet + (rose - violet) * pink[..., None]
    tint = tint + (cream - tint) * (0.70 * warm)[..., None]
    img = sky * (1 - 0.45 * dust * halo)[..., None]
    img = img + (halo * (1 - 0.70 * dust) * (0.72 + 0.56 * grain))[..., None] * np.array((0.135, 0.100, 0.300), np.float32)
    img = img + (lum * 1.08)[..., None] * tint
    # faint brownish glow inside the dust, so the lanes are not flat black
    img = img + (dust * halo * 0.12)[..., None] * np.array((0.60, 0.32, 0.46), np.float32)
    return img, np.clip(halo * 1.1 * (1 - 0.75 * dust), 0, 1)


def sky_header(c):
    x, y = c.x, c.y
    # the nebula is soft, so half resolution is enough; edges and stars use the full grid
    low = Canvas(c.w, c.h, *c.out, ss=2)
    lo_img, look = nebula(low.x, low.y)
    up = lambda m: np.asarray(Image.fromarray(m.astype(np.float32)).resize((x.shape[1], x.shape[0]), Image.BILINEAR))
    img = np.stack([up(lo_img[..., i]) for i in range(3)], 2)

    # stars: a fine dusting that thickens on the band, then a few brighter ones
    rng = np.random.default_rng(2027)

    def splat(sx, sy, amp, sigma, color):
        r = int(np.ceil(3.2 * sigma / c.px))
        ix, iy = int(sx / c.px), int(sy / c.px)
        y0, y1, x0, x1 = max(0, iy - r), min(x.shape[0], iy + r + 1), max(0, ix - r), min(x.shape[1], ix + r + 1)
        if y0 < y1 and x0 < x1:
            d2 = (x[y0:y1, x0:x1] - sx) ** 2 + (y[y0:y1, x0:x1] - sy) ** 2
            img[y0:y1, x0:x1] += (amp * np.exp(-d2 / (2 * sigma * sigma)))[..., None] * color

    tones = np.array(((0.80, 0.84, 1.0), (0.93, 0.88, 1.0), (1.0, 0.93, 0.90), (0.70, 0.74, 1.0)), np.float32)
    n = 0
    while n < 3600:
        sx, sy, roll = rng.uniform(0, 480), rng.uniform(14, 240), rng.random()
        p = look[min(int(sy / low.px), look.shape[0] - 1), min(int(sx / low.px), look.shape[1] - 1)]
        if roll < 0.08 + 0.92 * p:
            splat(sx, sy, min(0.75, 0.10 + 0.12 * rng.pareto(2.2)), 0.40, tones[rng.integers(4)])
            n += 1
    for _ in range(95):
        splat(rng.uniform(0, 480), rng.uniform(22, 236), rng.uniform(0.5, 1.0), rng.uniform(0.46, 0.64), tones[rng.integers(4)])
    placed = []
    while len(placed) < 11:
        sx, sy = rng.uniform(16, 464), rng.uniform(72, 194)
        if any(np.hypot(sx - a, sy - b) < 52 for a, b in placed):
            continue
        placed.append((sx, sy))
        tone = tones[rng.integers(4)]
        splat(sx, sy, 1.25, 0.80, tone)
        splat(sx, sy, 0.15, 2.3, np.array((0.55, 0.5, 1.0), np.float32))
    img *= smooth(0, 78, y + 14)[..., None]  # quiet top edge behind the title

    # mountains, far to near (only the rows they can reach)
    k0 = int(170 / c.px)
    mx, my, land = x[k0:], y[k0:], img[k0:]
    layers = (
        # seed, base y, main peaks (x, height, half width), roughness, colour, lit colour, fade depth
        (301, 226, ((92, 11, 74), (330, 13, 90), (428, 17, 70)), 7, (0.074, 0.092, 0.205), (0.100, 0.122, 0.250), 40),
        (331, 235, ((232, 36, 86), (190, 22, 60), (56, 15, 66), (402, 15, 60)), 10, (0.022, 0.029, 0.078), (0.080, 0.094, 0.190), 32),
        (367, 247, ((128, 14, 80), (300, 13, 90), (448, 17, 76), (10, 14, 60)), 9, (0.008, 0.010, 0.030), (0.028, 0.034, 0.078), 20),
    )
    for seed, base, peaks, rough, dark, lit, depth in layers:
        top = ridge_line(x[0], seed, base, peaks, rough)
        below = np.maximum(my - top[None, :], 0)
        # relief: crests of ridged noise, lit from the right, fading down the slope
        relief = lambda dx: sum(
            a * (1 - np.abs(2 * value_noise((mx + dx + 0.35 * below) / w, (my + 0.2 * mx) / (w * 0.85), seed + 50 + i) - 1))
            for i, (w, a) in enumerate(((17, 1.0), (8, 0.5), (3.8, 0.25))))
        light = np.clip((relief(0.0) - relief(1.1)) * 3.4, 0, 1) * np.exp(-below / 15) * smooth(0, 3, below + 0.8)
        dark, lit = np.array(dark, np.float32), np.array(lit, np.float32)
        col = (dark + (lit - dark) * light[..., None]) * np.clip(1 - below / (depth * 1.7), 0, 1)[..., None]
        k = c.cover(top[None, :] - my)[..., None]
        land[:] = col * k + land * (1 - k)
    img *= (1 - smooth(236, 266, y))[..., None]
    img = 1 - np.exp(-1.18 * np.maximum(img, 0))  # soft shoulder instead of clipping
    c.over(img, np.ones_like(x))


def icon(c):
    d = circle(c, 124, 124, 123.5)
    r = np.hypot(c.x - 124, c.y - 100) / 150
    base = np.array((0.020, 0.022, 0.055), np.float32) + (np.array((0.075, 0.065, 0.170), np.float32) - np.array((0.020, 0.022, 0.055), np.float32)) * np.exp(-(r * 1.35) ** 2)[..., None]
    c.over(base, c.cover(d))
    for sx, sy, sr, sa in ((66, 60, 1.7, 0.55), (196, 172, 1.9, 0.6), (178, 48, 1.4, 0.45), (44, 146, 1.3, 0.4), (150, 206, 1.4, 0.45), (212, 116, 1.3, 0.4), (104, 34, 1.2, 0.35)):
        c.shape(WHITE, circle(c, sx, sy, sr), sa)
    shade = smooth(60, 200, c.x * 0.45 + c.y * 0.75)[..., None]
    lav = rgb((0xD0, 0xBC, 0xFF)) + (rgb((0xAC, 0x8E, 0xFA)) - rgb((0xD0, 0xBC, 0xFF))) * shade
    c.over(lav.astype(np.float32), c.cover(crescent_sdf(c, 113, 133, 70)))
    s = star4(c, 150, 102, 34)
    c.over(rgb(VIOLET), 0.32 * np.exp(-np.hypot(c.x - 150, c.y - 102) ** 2 / 420))
    c.shape((0xE6, 0xDA, 0xFF), s)


def crescent(c):
    c.shape(LAV, crescent_sdf(c, 19.6, 20.4, 16.6))


def pointer(cx, cy, k):
    """Navigation arrow pointing up, rotation centre (cx, cy), scale k."""
    return [(cx + a * k, cy + b * k) for a, b in ((0, -90), (58, 68), (0, 38), (-58, 68))]


def arrow(c):
    # every corner stays within 68 units of the centre, so the rotated arrow clears the text below it
    d = polygon(c, pointer(100, 100, 0.75))
    c.shape((0x10, 0x10, 0x28), d)
    t = np.clip((c.y - 32) / 120, 0, 1)[..., None]
    lav = rgb((0xD2, 0xC0, 0xFF)) + (rgb((0xB2, 0x96, 0xFB)) - rgb((0xD2, 0xC0, 0xFF))) * t
    c.over(lav.astype(np.float32), c.cover(np.maximum(d, -(d + 6.4))))


def nav_small(c):
    a = np.radians(45)
    pts = [(17 + (x * np.cos(a) - y * np.sin(a)), 17 + (x * np.sin(a) + y * np.cos(a))) for x, y in pointer(0, 0, 0.17)]
    c.shape((0, 0, 0), polygon(c, [(float(x) + 2.1, float(y) - 2.1) for x, y in pts]) - 0.5)


def finder_ticks(c):
    kinds = {}
    for deg in range(-90, 91, 5):
        if deg == 0:
            continue  # the fixed index sits here
        if deg % 30 == 0:
            r0, r1, w, a = 205, 226, 4.4, 1.0
        elif deg % 15 == 0:
            r0, r1, w, a = 208, 225, 3.0, 0.95
        else:
            r0, r1, w, a = 212, 224, 2.3, 0.72
        t = np.radians(deg)
        m = (r0 + r1) / 2
        # draw each tick only in its own small window, then paint all ticks of a kind at once
        cx, cy = 240 + m * np.sin(t), 240 - m * np.cos(t)
        win = np.s_[max(0, int((cy - 14) / c.px)):int((cy + 14) / c.px), max(0, int((cx - 14) / c.px)):int((cx + 14) / c.px)]
        part = Canvas.__new__(Canvas)
        part.x, part.y, part.px = c.x[win], c.y[win], c.px
        layer = kinds.setdefault(a, np.zeros_like(c.a))
        layer[win] = np.maximum(layer[win], part.cover(bar(part, cx, cy, (r1 - r0) / 2, w / 2, t - np.pi / 2)))
    for a, layer in kinds.items():
        c.over(LAV, layer * a)


def finder_index(c):
    d = polygon(c, [(14, 3.0), (25.2, 31.0), (2.8, 31.0)]) - 1.3
    t = np.clip(c.y / 34, 0, 1)[..., None]
    lav = rgb((0xD4, 0xC4, 0xFF)) + (rgb((0xB4, 0x98, 0xFC)) - rgb((0xD4, 0xC4, 0xFF))) * t
    c.over(lav.astype(np.float32), c.cover(d))


def glow_star(c, r, glow, mid, hot, spread):
    q = np.hypot(c.x - 36, c.y - 36)
    edge = 1 - smooth(27, 35.5, q)
    c.over(rgb(glow), (0.62 * np.exp(-((q / spread) ** 2)) + 0.20 * np.exp(-q / 11)) * edge)
    s = star4(c, 36, 36, r, 0.42)
    c.over(rgb(mid), 0.75 * np.exp(-np.maximum(s, 0) / 1.3) * edge)
    c.shape(hot, star4(c, 36, 36, r * 0.94, 0.45))
    c.over(rgb((255, 255, 255)), np.exp(-((q / 4.6) ** 2)))


def target(c):
    glow_star(c, 30, VIOLET, (0xC9, 0xAE, 0xFF), (0xF6, 0xF1, 0xFF), 11)


def core_target(c):
    glow_star(c, 21, (0xFF, 0xA8, 0x4C), GOLD, (0xFF, 0xF1, 0xD8), 10.5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = 36 + sx * 30, 36 + sy * 30
            d = np.minimum(bar(c, cx - sx * 6.5, cy, 8.5, 2, 0), bar(c, cx, cy - sy * 6.5, 8.5, 2, np.pi / 2))
            c.shape((0xC9, 0xB3, 0xFF), d)


def fade_bottom(c):
    c.over((0, 0, 0), smooth(0, 142, c.y) ** 1.15)


def glow(size, color, inner, peak, seed):
    def draw(c):
        h = size / 2
        q = np.hypot(c.x - h, c.y - h) / h
        # soft falloff that is exactly zero at the edge, gently broken up like star clouds
        soft = np.exp(-((q / 0.47) ** 2)) * (1 - smooth(0.62, 0.98, q))
        n = fbm(c.x / size * 6, c.y / size * 6, seed, 4, 0.6)
        col = rgb(color) + (rgb(inner) - rgb(color)) * np.exp(-((q / 0.36) ** 2))[..., None]
        c.over(col.astype(np.float32), peak * soft * (0.62 + 0.76 * smooth(0.28, 0.74, n)))
    return draw


ICON_W = 3.2


def ic_list(c):
    for y, w in ((12, 36), (22, 36), (32, 30)):
        c.shape(LAV, circle(c, 9, y, 2.5))
        c.shape(LAV, seg(c, 16.5, y, w, y, ICON_W))


def ic_moon(c):
    c.shape(LAV, crescent_sdf(c, 21.4, 22.6, 15.6))


def ic_pin(c):
    # tear drop: circle head joined to a point by its two tangents
    cx, cy, r, tip = 22, 18, 10.6, 38.5
    s = r / (tip - cy)
    tx, ty = r * np.sqrt(1 - s * s), cy + r * s
    tri = polygon(c, [(cx - float(tx), float(ty)), (cx + float(tx), float(ty)), (cx, tip)])
    d = np.minimum(circle(c, cx, cy, r), tri)
    inner = np.minimum(circle(c, cx, cy, r - ICON_W), polygon(c, [(cx - 6.2, 22.2), (cx + 6.2, 22.2), (cx, tip - 5.6)]))
    c.shape(LAV, np.maximum(d, -inner))
    c.shape(LAV, circle(c, cx, cy, 3.1))


def ic_gear(c):
    q, a = np.hypot(c.x - 22, c.y - 22), np.arctan2(c.y - 22, c.x - 22)
    teeth = smooth(-0.35, 0.35, np.cos(8 * a))
    c.shape(LAV, np.maximum(q - (12.6 + 4.0 * teeth), 7.6 - q) * 0.9)


def ic_red(c):
    # night mode: a half-filled disc, in the night red
    c.shape(NIGHT_RED, ring(c, 22, 22, 14.6, ICON_W))
    c.shape(NIGHT_RED, np.maximum(circle(c, 22, 22, 14.6), 22 - c.x))


def ic_demo(c):
    c.shape(LAV, ring(c, 22, 22, 15, ICON_W))
    c.shape(LAV, polygon(c, [(18.4, 16.4), (28.0, 22.0), (18.4, 27.6)]) - 0.9)


def ic_info(c):
    c.shape(LAV, ring(c, 22, 22, 15, ICON_W))
    c.shape(LAV, circle(c, 22, 15.2, 2.2))
    c.shape(LAV, seg(c, 22, 21.4, 22, 29, 3.6))


def ic_search(c):
    c.shape(LAV, ring(c, 19.5, 19.5, 11.2, ICON_W))
    c.shape(LAV, seg(c, 28.2, 28.2, 35, 35, 4.0))


def ic_coords(c):
    # a globe: outline, equator and one meridian
    c.shape(LAV, ring(c, 22, 22, 15, ICON_W))
    c.shape(LAV, seg(c, 8.5, 22, 35.5, 22, 2.6))
    q = np.hypot((c.x - 22) / 6.6, (c.y - 22) / 14.0)
    c.shape(LAV, (np.abs(q - 1) * 6.6 - 1.4))


def ic_finder(c):
    c.shape(LAV, circle(c, 22, 22, 18))
    a = np.radians(45)
    pts = [(22 + (x * np.cos(a) - y * np.sin(a)), 22 + (x * np.sin(a) + y * np.cos(a))) for x, y in pointer(0, 0, 0.13)]
    c.shape((0, 0, 0), polygon(c, [(float(x) + 1.6, float(y) - 1.6) for x, y in pts]) - 0.4)


def ic_back(c):
    c.shape(LAV, path(c, [(26.5, 10.5), (15, 22), (26.5, 33.5)], 3.8))


ASSETS = {
    "icon": (248, 248, icon),
    "sky_header": (480, 270, sky_header),
    "crescent": (40, 40, crescent),
    "nav_small": (34, 34, nav_small),
    "finder_ticks": (480, 250, finder_ticks),
    "finder_index": (28, 34, finder_index),
    "arrow": (200, 200, arrow),
    "target": (72, 72, target),
    "core_target": (72, 72, core_target),
    "fade_bottom": (480, 210, fade_bottom),
    "glow_a": (96, 96, glow(96, (0x5A, 0x48, 0xC8), (0x86, 0x6C, 0xE0), 0.42, 501)),
    "glow_b": (64, 64, glow(64, (0x9A, 0x62, 0xC8), (0xD0, 0x8C, 0xCC), 0.50, 521)),
    "glow_c": (40, 40, glow(40, (0xE0, 0x9C, 0xA0), (0xFF, 0xD8, 0xB8), 0.62, 541)),
    "ic_list": (44, 44, ic_list),
    "ic_moon": (44, 44, ic_moon),
    "ic_pin": (44, 44, ic_pin),
    "ic_gear": (44, 44, ic_gear),
    "ic_red": (44, 44, ic_red),
    "ic_demo": (44, 44, ic_demo),
    "ic_info": (44, 44, ic_info),
    "ic_search": (44, 44, ic_search),
    "ic_coords": (44, 44, ic_coords),
    "ic_finder": (44, 44, ic_finder),
    "ic_back": (44, 44, ic_back),
}


def size_s(name, w, h):
    """Rectangular-watch size: x 0.8125, width rounded to an even number, squares stay square."""
    if name == "icon":
        return 124, 124
    sw = 2 * int(w * SCALE_S / 2 + 0.5)
    return sw, sw if w == h else int(h * SCALE_S + 0.5)


def to_red(name, px):
    """Luminance into the red channel. Lavender lands on the UI's night red (0xE0)."""
    lum = px[..., 0] * 0.30 + px[..., 1] * 0.59 + px[..., 2] * 0.11
    if name == "ic_red":
        lum = np.full_like(lum, 0.72)
    gain = 1.05 if name == "sky_header" else 1.22
    out = np.zeros_like(px)
    out[..., 0] = np.minimum(lum * gain, 0.90 if name != "sky_header" else 0.82)
    out[..., 3] = px[..., 3]
    return out


def save(px, file):
    file.parent.mkdir(parents=True, exist_ok=True)
    b = (px * 255 + 0.5).astype(np.uint8)
    b[b[..., 3] == 0] = 0  # no stray colour under transparent pixels
    Image.fromarray(b, "RGBA").save(file, optimize=True)
    return file.stat().st_size


def main(only):
    t0 = time.time()
    if not only:
        print("sky.js: %d stars, %d segments, %d dust grains, %d bytes" % sky_data.build(ROOT / "lib" / "data" / "sky.js"))
    total = 0
    for name, (w, h, draw) in ASSETS.items():
        if only and name not in only:
            continue
        sizes = []
        for shape in ("r", "s"):
            ow, oh = (w, h) if shape == "r" else size_s(name, w, h)
            c = Canvas(w, h, ow, oh)
            draw(c)
            px = c.image()
            base = ROOT / "assets" / f"common.{shape}"
            n = save(px, base / f"{name}.png") + save(to_red(name, px), base / "red" / f"{name}.png")
            total += n
            sizes.append(f"{shape} {ow}x{oh} {n / 1024:.1f} KB")
        print(f"{name:13s} " + "   ".join(sizes))
    print(f"total {total / 1024:.0f} KB in {time.time() - t0:.1f} s")


if __name__ == "__main__":
    main(set(sys.argv[1:]))
