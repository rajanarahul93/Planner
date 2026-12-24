import { describe, expect, it } from 'vitest'
import { arcPoint, CLEAR, CLEAR_PAD, horizonY, layoutPlants, placeBalloon, placeBody, sunRadius, type Rect } from './sky'

// Header boxes measured in the browser (layer coords), plus a long-name variant that wraps on mobile.
const DESKTOP = { w: 1344, h: 492, keep: [{ l: 48, t: 39, r: 471, b: 117 }, { l: 48, t: 119, r: 309, b: 138 }, { l: 48, t: 152, r: 165, b: 180 }, { l: 173, t: 152, r: 290, b: 180 }, { l: 1099, t: 48, r: 1296, b: 88 }] }
const MOBILE = { w: 398, h: 572, keep: [{ l: 36, t: 30, r: 307, b: 80 }, { l: 36, t: 84, r: 281, b: 102 }, { l: 36, t: 117, r: 153, b: 144 }, { l: 161, t: 117, r: 278, b: 144 }, { l: 36, t: 156, r: 269, b: 204 }] }
const longName = (s: typeof DESKTOP, grow: number, push: number) => ({
  ...s, keep: s.keep.map((r, i) => (i === 0 ? { ...r, r: Math.min(s.w - 20, r.r + grow), b: r.b + push } : { ...r, t: r.t + push, b: r.b + push })),
})
const LAYOUTS = { desktop: DESKTOP, mobile: MOBILE, 'desktop long name': longName(DESKTOP, 260, 0), 'mobile long name': longName(MOBILE, 60, 42) }
const PREF = { dawn: 66, day: 26, dusk: -70, night: 52 }

const dist = (x: number, y: number, r: Rect) => Math.hypot(Math.max(r.l - x, 0, x - r.r), Math.max(r.t - y, 0, y - r.b))
const overlap = (a: Rect, b: Rect) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b

describe('sun, moon and balloon stay clear of the header', () => {
  for (const [name, L] of Object.entries(LAYOUTS)) {
    for (const [time, pref] of Object.entries(PREF)) {
      it(`${name} · ${time}`, () => {
        const R = sunRadius(L.w, L.h)
        const sol = placeBody(pref, L.w, L.h, L.keep)
        expect(sol.cost).toBeLessThan(Infinity)
        const p = arcPoint(sol.a, sol.k, L.w, L.h)
        expect(p.y).toBeLessThan(horizonY(L.w, L.h))
        for (const r of L.keep) expect(dist(p.x, p.y, r)).toBeGreaterThanOrEqual(CLEAR * R + CLEAR_PAD)
        const s = Math.max(L.w / 1600, L.h / 560) * 0.8
        const size = { w: 64 * s, h: 86 * s }
        const b = placeBalloon(L.w, L.h, L.keep, p, size)
        expect(b.cost).toBeLessThan(Infinity)
        const box = { l: b.x - size.w / 2, r: b.x + size.w / 2, t: b.y - size.h / 2 - 10, b: b.y + size.h / 2 + 10 }
        for (const r of L.keep) expect(overlap(box, r)).toBe(false)
        expect(dist(p.x, p.y, box)).toBeGreaterThanOrEqual(CLEAR * R)
      })
    }
  }
})

describe('plant layout', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `habit-${i}`)
  for (const L of [DESKTOP, MOBILE]) {
    for (const n of [1, 5, 14]) {
      it(`${n} plants at ${L.w}px`, () => {
        const spots = layoutPlants(ids(n), L.w, L.h)
        const header = Math.max(...L.keep.map((r) => r.b))
        for (const s of spots) {
          // inside the visible banner (layer has a 16px bleed), with room for parallax and sway
          expect(s.x - s.size / 2).toBeGreaterThanOrEqual(16 + 14)
          expect(s.x + s.size / 2).toBeLessThanOrEqual(L.w - 16 - 14)
          expect(L.h - s.bottom - (s.size * 11) / 6 * s.tall).toBeGreaterThan(header) // never grows into the header
          expect(s.size).toBeGreaterThanOrEqual(34) // visual size; the button stays >= 44px
        }
        for (const back of [true, false]) {
          const row = spots.filter((s) => s.back === back).sort((a, b) => a.x - b.x)
          for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThanOrEqual(row[i].size * 0.85)
        }
      })
    }
  }
  it('plants are ~1.5x the old size when roomy', () => {
    expect(layoutPlants(ids(5), DESKTOP.w, DESKTOP.h)[0].size).toBe(114)
    expect(layoutPlants(ids(5), MOBILE.w, MOBILE.h)[0].size).toBe(72)
  })
})
