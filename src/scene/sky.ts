// Where the sun, moon and balloon sit, kept clear of the header (greeting, chips, time switcher).
// All coordinates are px inside a scene layer of size w×h.

export interface Rect { l: number; t: number; r: number; b: number }

export const VB = { w: 1600, h: 560, horizon: 310 } // artwork viewBox; horizon = far-hill skyline

/** Sun glow: radial alpha `peak` at the centre, fading to 0 at `extent`×R. Header text stays `clear`×R + CLEAR_PAD away. */
export const SUN_GLOW = { peak: 0.5, extent: 2.2 }
export const MOON_GLOW = { peak: 0.28, extent: 1.9 }
export const CLEAR = 1.3
export const CLEAR_PAD = 8
/** Strongest glow alpha that can reach header text, given the clearance above. */
export const glowAtText = (g: { peak: number; extent: number }) => Math.max(0, g.peak * (1 - CLEAR / g.extent))

export const sunRadius = (w: number, h: number) => Math.max(16, Math.min(30, Math.min(w * 0.06, h * 0.05)))

/** y of the far-hill skyline for a `xMidYMax slice` viewBox. */
export const horizonY = (w: number, h: number) => {
  const s = Math.max(w / VB.w, h / VB.h)
  return h - VB.h * s + VB.horizon * s
}

/** Point on the sun's arc. a = degrees from straight up, k = arc height as a fraction of the horizon height. */
export const arcPoint = (a: number, k: number, w: number, h: number) => {
  const hz = horizonY(w, h)
  const r = (a * Math.PI) / 180
  return { x: w / 2 + w * 0.4 * Math.sin(r), y: hz - hz * k * Math.cos(r) }
}

const distToRect = (x: number, y: number, r: Rect) => Math.hypot(Math.max(r.l - x, 0, x - r.r), Math.max(r.t - y, 0, y - r.b))
const rectsOverlap = (a: Rect, b: Rect) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b

/** Nearest (angle, arc height) to the preferred one where the disc and its bright glow core clear every header rect. */
export function placeBody(prefAngle: number, w: number, h: number, keep: Rect[], k0 = 0.8) {
  const R = sunRadius(w, h)
  const hz = horizonY(w, h)
  let best = { a: prefAngle, k: 0.3, cost: Infinity }
  for (let k = k0; k >= 0.12; k -= 0.04) {
    for (let da = 0; da <= 84; da += 2) {
      for (const a of [prefAngle + da, prefAngle - da]) {
        if (Math.abs(a) > 86) continue
        const p = arcPoint(a, k, w, h)
        if (p.y > hz - 0.25 * R || p.x < R || p.x > w - R) continue
        if (keep.some((r) => distToRect(p.x, p.y, r) < CLEAR * R + CLEAR_PAD)) continue
        const cost = da / 90 + (k0 - k) * 0.6
        if (cost < best.cost) best = { a, k, cost }
      }
    }
  }
  return best
}

/** Balloon box (incl. its float) placed in free sky: clear of header rects and the sun's glow core, above the hills. */
export function placeBalloon(w: number, h: number, keep: Rect[], body: { x: number; y: number }, size: { w: number; h: number }, prefX = 0.42) {
  const R = sunRadius(w, h)
  const hz = horizonY(w, h)
  const FLOAT = 10
  let best = { x: w * prefX, y: hz * 0.55, cost: Infinity }
  for (let fx = 0.12; fx <= 0.88; fx += 0.02) {
    // may hang a little in front of the far hills (it sits above them in the layer stack)
    for (let y = size.h / 2 + FLOAT + 4; y <= hz - size.h * 0.1; y += 4) {
      const x = w * fx
      const box = { l: x - size.w / 2 - CLEAR_PAD, r: x + size.w / 2 + CLEAR_PAD, t: y - size.h / 2 - FLOAT - CLEAR_PAD, b: y + size.h / 2 + FLOAT + CLEAR_PAD }
      if (keep.some((r) => rectsOverlap(box, r))) continue
      if (distToRect(body.x, body.y, box) < CLEAR * R) continue
      const cost = Math.abs(fx - prefX) + Math.abs(y / hz - 0.55) * 0.5
      if (cost < best.cost) best = { x, y, cost }
    }
  }
  return best
}

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
const unit = (s: string, salt: number) => ((hash(s) ^ (salt * 2654435761)) >>> 0) % 1000 / 1000

export interface PlantSpot { x: number; bottom: number; size: number; back: boolean; tall: number }

/**
 * Spread plants across the foreground. Roomy: one row with slight depth steps. Crowded: two staggered rows
 * (back row higher and smaller). size = button width in px; the plant art is 60×110, so height = size × 11/6.
 */
export function layoutPlants(ids: string[], w: number, h: number): PlantSpot[] {
  const n = ids.length
  const base = Math.max(72, Math.min(114, w * 0.12))
  // keep whole blooms visible: 16px layer bleed + up to 14px parallax + sway (2.5deg of a stem ~2x the plant width)
  const edge = (s: number) => s / 2 + 30 + s * 0.1
  const fit = (pad: number) => {
    const span = n > 1 ? Math.min(w - 2 * Math.max(w * 0.07, pad), (n - 1) * base * 2.4) : 0
    const step = n > 1 ? span / (n - 1) : 0
    const crowded = n > 1 && step < base * 1.05
    return { span, step, crowded, size: crowded ? Math.min(base, step * 2 * 0.92) : base }
  }
  let { span, step, crowded, size } = fit(edge(base))
  if (crowded) ({ span, step, crowded, size } = fit(edge(size))) // smaller plants need less edge room
  return ids.map((id, i) => {
    const back = i % 2 === 1
    const s = back ? size * (crowded ? 0.84 : 0.92) : size
    const jitter = n > 1 ? (unit(id, 1) - 0.5) * step * 0.24 : 0
    const x = Math.min(w - edge(s), Math.max(edge(s), w / 2 - span / 2 + i * step + jitter))
    return { x, size: s, back, bottom: h * (0.03 + (back ? (crowded ? 0.07 : 0.025) : 0)), tall: 0.88 + unit(id, 2) * 0.24 }
  })
}
