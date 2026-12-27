// Sky chart geometry. Pure: no @zos imports, no drawing.
// Zenith-centred map seen looking up: north at the top, east on the left.
// r = R * (90 - alt) / 90,  x = cx - r * sin(az),  y = cy - r * cos(az).
// A geometry g is { cx, cy, R } in any unit; results come back in the same unit.
// Points are flat arrays so a frame makes little garbage on the watch.

const D2R = Math.PI / 180
const R_PER_RAD = 2 / Math.PI

/** Altitude and azimuth in degrees -> chart point. Below the horizon gives null. */
export function projectAltAz(altDeg, azDeg, g) {
  if (!(altDeg >= 0)) return null
  const r = (g.R * (90 - altDeg)) / 90
  return { x: g.cx - r * Math.sin(azDeg * D2R), y: g.cy - r * Math.cos(azDeg * D2R) }
}

/** Same projection from a local [east, north, up] unit vector, without angles. Writes out[o], out[o+1]. */
function projectEnu(e, n, u, g, out, o) {
  const h = Math.sqrt(e * e + n * n)
  if (h < 1e-9) {
    out[o] = g.cx
    out[o + 1] = g.cy
    return
  }
  const k = (g.R * R_PER_RAD * Math.atan2(h, u)) / h
  out[o] = g.cx - k * e
  out[o + 1] = g.cy - k * n
}

/**
 * Clip a segment of two [e,n,u] vectors at the horizon.
 * Returns [x1,y1,x2,y2] or null when both ends are below it. Because every kept point is
 * above the horizon the map is continuous there, so a segment can never wrap across the chart.
 */
export function clipSegment(a, b, g) {
  if (a[2] <= 0 && b[2] <= 0) return null
  let p = a
  let q = b
  if (a[2] < 0) p = horizonPoint(a, b)
  else if (b[2] < 0) q = horizonPoint(b, a)
  const out = [0, 0, 0, 0]
  projectEnu(p[0], p[1], p[2], g, out, 0)
  projectEnu(q[0], q[1], q[2], g, out, 2)
  return out
}

function horizonPoint(below, above) {
  const t = below[2] / (below[2] - above[2])
  return [below[0] + t * (above[0] - below[0]), below[1] + t * (above[1] - below[1]), 0]
}

/** Dot radius in design units for a visual magnitude. */
export function starRadius(mag) {
  if (mag < 0.2) return 4
  if (mag < 1.3) return 3
  if (mag < 2.4) return 2
  return 1
}

/**
 * Splits the catalogue once: "bright" stars and figure ends are drawn in every frame,
 * the rest only when the chart is at rest.
 */
export function prepareSky(data, brightMag) {
  const lim = brightMag === undefined ? 2.3 : brightMag
  const n = data.STARS.length / 4
  const inFigure = []
  for (let i = 0; i < data.LINES.length; i++) inFigure[data.LINES[i]] = true
  const base = []
  const faint = []
  for (let i = 0; i < n; i++) (data.STARS[i * 4 + 3] <= lim || inFigure[i] ? base : faint).push(i)
  return { data, base, faint, enu: new Array(n * 3).fill(0) }
}

function rotate(M, src, i, out, o) {
  const x = src[i]
  const y = src[i + 1]
  const z = src[i + 2]
  out[o] = M[0] * x + M[1] * y + M[2] * z
  out[o + 1] = M[3] * x + M[4] * y + M[5] * z
  out[o + 2] = M[6] * x + M[7] * y + M[8] * z
}

const xy = [0, 0]

function starList(sky, list, M, g) {
  const S = sky.data.STARS
  const out = []
  for (let k = 0; k < list.length; k++) {
    const i = list[k]
    const o = i * 3
    rotate(M, S, i * 4, sky.enu, o)
    if (sky.enu[o + 2] <= 0) continue
    projectEnu(sky.enu[o], sky.enu[o + 1], sky.enu[o + 2], g, xy, 0)
    out.push(xy[0], xy[1], S[i * 4 + 3])
  }
  return out
}

/**
 * The part drawn on every step, also while scrubbing.
 * stars: [x, y, mag, ...]   lines: [x1, y1, x2, y2, ...]
 * band:  [x, y, bright 0..1, halfWidth (chart units), fade 0..1, ...]  every `bandStep`-th plane sample.
 * fade drops to 0 at the horizon so the soft band ends there instead of spilling over.
 */
export function baseFrame(sky, M, g, bandStep) {
  const stars = starList(sky, sky.base, M, g)
  const L = sky.data.LINES
  const E = sky.enu
  const lines = []
  for (let i = 0; i < L.length; i += 2) {
    const a = L[i] * 3
    const b = L[i + 1] * 3
    if (E[a + 2] <= 0 && E[b + 2] <= 0) continue
    const s = clipSegment([E[a], E[a + 1], E[a + 2]], [E[b], E[b + 1], E[b + 2]], g)
    if (s) lines.push(s[0], s[1], s[2], s[3])
  }
  return { stars, lines, band: bandList(sky, M, g, bandStep || 1) }
}

function bandList(sky, M, g, step) {
  const P = sky.data.PLANE
  const out = []
  const v = [0, 0, 0]
  for (let i = 0; i < P.length; i += 5 * step) {
    rotate(M, P, i, v, 0)
    if (v[2] <= 0) continue
    projectEnu(v[0], v[1], v[2], g, xy, 0)
    out.push(xy[0], xy[1], P[i + 3], (P[i + 4] * g.R) / 90, Math.min(1, v[2] / 0.26))
  }
  return out
}

/** Extra detail for a chart at rest. stars: [x,y,mag,...]  dust: [x,y,shade,...] */
export function detailFrame(sky, M, g) {
  const D = sky.data.DUST
  const dust = []
  const v = [0, 0, 0]
  for (let i = 0; i < D.length; i += 4) {
    rotate(M, D, i, v, 0)
    if (v[2] <= 0) continue
    projectEnu(v[0], v[1], v[2], g, xy, 0)
    dust.push(xy[0], xy[1], D[i + 3])
  }
  return { stars: starList(sky, sky.faint, M, g), dust }
}

export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Is a rect fully inside a circle { cx, cy, r }? */
export function rectInCircle(b, c) {
  const dx = Math.max(Math.abs(b.x - c.cx), Math.abs(b.x + b.w - c.cx))
  const dy = Math.max(Math.abs(b.y - c.cy), Math.abs(b.y + b.h - c.cy))
  return dx * dx + dy * dy <= c.r * c.r
}

/**
 * Finds a place for a w x h label beside a marker at (x, y) whose half size is `half`.
 * Order: right, left, above, below, then the diagonals. `fits(rect)` tests the screen shape,
 * `avoid` lists occupied rects. Returns {x,y} (top-left), or null if nothing is free.
 */
export function placeLabel(x, y, half, w, h, avoid, fits) {
  const gap = 6
  const near = half + gap
  const spots = [
    [x + near, y - h / 2],
    [x - near - w, y - h / 2],
    [x - w / 2, y - near - h],
    [x - w / 2, y + near],
    [x + half * 0.5, y - near - h],
    [x - half * 0.5 - w, y - near - h],
    [x + half * 0.5, y + near],
    [x - half * 0.5 - w, y + near],
  ]
  for (let i = 0; i < spots.length; i++) {
    const r = { x: spots[i][0], y: spots[i][1], w, h }
    if (!fits(r)) continue
    let ok = true
    for (let j = 0; ok && j < avoid.length; j++) ok = !rectsOverlap(r, avoid[j])
    if (ok) return { x: r.x, y: r.y }
  }
  return null
}

const MIN = 60000
export const STEP_MIN = 10

/** Next (dir > 0) or previous 10-minute mark on the local clock. offsetMin is the site's UTC offset. */
export function stepTime(utcMs, dir, offsetMin) {
  const s = STEP_MIN * MIN
  const local = (utcMs + offsetMin * MIN) / s
  const n = dir > 0 ? Math.floor(local) + dir : Math.ceil(local) + dir
  return n * s - offsetMin * MIN
}

/** Nearest 10-minute mark on the local clock. */
export function snapTime(utcMs, offsetMin) {
  const s = STEP_MIN * MIN
  return Math.round((utcMs + offsetMin * MIN) / s) * s - offsetMin * MIN
}

/**
 * Ruler ticks around utcMs. One tick per 10 minutes, `gap` units apart, within +-half units.
 * Returns [dx, kind, ...] with kind 2 = full hour, 1 = half hour, 0 = other.
 */
export function rulerTicks(utcMs, offsetMin, gap, half) {
  const pos = (utcMs + offsetMin * MIN) / (STEP_MIN * MIN)
  const out = []
  for (let i = Math.ceil(pos - half / gap); (i - pos) * gap <= half; i++) {
    const m = ((i % 6) + 6) % 6
    out.push((i - pos) * gap, m === 0 ? 2 : m === 3 ? 1 : 0)
  }
  return out
}

/** Short word for how bright the sky is; '' once the Sun is 18 degrees down. */
export function skyState(sunAltDeg) {
  if (sunAltDeg > -0.833) return 'daylight'
  return sunAltDeg > -18 ? 'twilight' : ''
}
