import type { TimeOfDay } from '../store'

/** Sky gradient stops, then per-layer colours. Every layer reads these as CSS vars (--m-*), so a time switch relights the whole scene. */
export interface Sky { top: string; mid: string; bot: string; midAt: number }

export const SKY: Record<TimeOfDay, Sky> = {
  dawn: { top: '#9fb1dd', mid: '#f2c3b4', bot: '#fde6c6', midAt: 0.6 },
  day: { top: '#7db4e0', mid: '#b8dcf1', bot: '#eef6ee', midAt: 0.55 },
  dusk: { top: '#332d55', mid: '#934f6e', bot: '#f3a46c', midAt: 0.72 },
  night: { top: '#0d172e', mid: '#1b2a4e', bot: '#3a4874', midAt: 0.6 },
}

// Colour vars (animated as <color>) and number vars (opacities, animated as <number>).
export const COLOR_KEYS = [
  'sun', 'cloud', 'cloudShade', 'far1', 'far2', 'mid1', 'mid2', 'near1', 'near2', 'rim', 'shade',
  'lake1', 'lake2', 'glint', 'wall', 'wallSide', 'roofL', 'roofR', 'door', 'window', 'tree1', 'tree2', 'trunk',
  'hull', 'sail', 'sailShade', 'balloonA', 'balloonB', 'smoke', 'stem', 'leaf', 'ink', 'inkSoft', 'halo',
] as const
export const NUMBER_KEYS = ['shadeL', 'shadeR', 'stars', 'windows', 'birds', 'hlL', 'hlR'] as const

type Pal = Record<(typeof COLOR_KEYS)[number], string> & Record<(typeof NUMBER_KEYS)[number], number>

export const PALETTE: Record<TimeOfDay, Pal> = {
  // Low sun on the right, peach haze.
  dawn: {
    sun: '#ffd49a', cloud: '#fff2ec', cloudShade: '#efcdcc',
    far1: '#bcabcb', far2: '#dbbdc2', mid1: '#a3b78d', mid2: '#7e9774', near1: '#88a86b', near2: '#5f8050',
    rim: '#ffe4bb', shade: '#3b2f4a', lake1: '#c4cbe7', lake2: '#eec8bf', glint: '#fff3e0',
    wall: '#dcbfa6', wallSide: '#f6dcc0', roofL: '#985643', roofR: '#d98563', door: '#7a4a3a', window: '#ffd98a',
    tree1: '#8eab74', tree2: '#5f7d55', trunk: '#6f5243', hull: '#8a5a44', sail: '#fff5ec', sailShade: '#e3cbc2',
    balloonA: '#e8836a', balloonB: '#f4c76e', smoke: '#f5e9e8', stem: '#6c9752', leaf: '#87b16a',
    ink: '#2a2034', inkSoft: '#3a2e44', halo: '#fff3ea',
    shadeL: 0.3, shadeR: 0, stars: 0.2, windows: 0.55, birds: 1, hlL: 0, hlR: 1,
  },
  // High sun, slightly right.
  day: {
    sun: '#fff5c9', cloud: '#ffffff', cloudShade: '#d6e5f0',
    far1: '#a9c7c3', far2: '#c9dece', mid1: '#9dc580', mid2: '#76a463', near1: '#8dbd63', near2: '#5d9048',
    rim: '#f6ffd8', shade: '#1f3a2a', lake1: '#7db6d6', lake2: '#bde2ea', glint: '#ffffff',
    wall: '#fbeedd', wallSide: '#d8bea4', roofL: '#b7634a', roofR: '#d98563', door: '#7a4a3a', window: '#cfe2ea',
    tree1: '#88ba66', tree2: '#4e8945', trunk: '#7a5a45', hull: '#9a5f45', sail: '#ffffff', sailShade: '#dce6ee',
    balloonA: '#ef8a6b', balloonB: '#f6d16a', smoke: '#f4f4f2', stem: '#5e9943', leaf: '#80c05b',
    ink: '#1c2930', inkSoft: '#2d3f47', halo: '#eef7fb',
    shadeL: 0.22, shadeR: 0, stars: 0, windows: 0, birds: 1, hlL: 0, hlR: 1,
  },
  // Low sun on the left, warm rim light, windows coming on.
  dusk: {
    sun: '#ffb168', cloud: '#5f4370', cloudShade: '#45335a',
    far1: '#7a5b86', far2: '#ad7389', mid1: '#7b7a5d', mid2: '#555948', near1: '#69794b', near2: '#414e35',
    rim: '#ffc58a', shade: '#241634', lake1: '#866897', lake2: '#efa47b', glint: '#ffd3a0',
    wall: '#e6ac88', wallSide: '#9c7468', roofL: '#c46a4e', roofR: '#8a4a3e', door: '#4e2c2a', window: '#ffcf7a',
    tree1: '#6a7650', tree2: '#3e4834', trunk: '#4a3530', hull: '#5a3a33', sail: '#f6d2b8', sailShade: '#bd8c84',
    balloonA: '#d06a5a', balloonB: '#e8a85c', smoke: '#c49ea6', stem: '#566a3e', leaf: '#71844e',
    ink: '#fff7ec', inkSoft: '#fff2e4', halo: '#2a2040',
    shadeL: 0, shadeR: 0.38, stars: 0.35, windows: 1, birds: 0.8, hlL: 1, hlR: 0,
  },
  // Moonlight from the upper right, cool and quiet.
  night: {
    sun: '#ffd49a', cloud: '#26324f', cloudShade: '#1b2440',
    far1: '#2b3a5e', far2: '#34436a', mid1: '#273b4a', mid2: '#1d2e3b', near1: '#22383f', near2: '#15262c',
    rim: '#c9d6ff', shade: '#050a18', lake1: '#1e2f52', lake2: '#3a4f7e', glint: '#e8ecff',
    wall: '#5f5b6e', wallSide: '#86829a', roofL: '#352c42', roofR: '#5a4a62', door: '#2a2230', window: '#ffcf6e',
    tree1: '#2a4048', tree2: '#18292f', trunk: '#2a2228', hull: '#3a2e36', sail: '#b8c0da', sailShade: '#8189a8',
    balloonA: '#7a5a6e', balloonB: '#8f7f64', smoke: '#56607e', stem: '#2f5146', leaf: '#3f6658',
    ink: '#fbf6ea', inkSoft: '#e3e7f4', halo: '#0b1428',
    shadeL: 0.3, shadeR: 0, stars: 1, windows: 1, birds: 0, hlL: 0, hlR: 1,
  },
}

export const skyCss = (s: Sky) => `linear-gradient(180deg, ${s.top} 0%, ${s.mid} ${s.midAt * 100}%, ${s.bot} 100%)`

export const paletteVars = (t: TimeOfDay) =>
  Object.fromEntries(Object.entries(PALETTE[t]).map(([k, v]) => [`--m-${k}`, String(v)])) as Record<string, string>

/** Register vars so the browser can tween them on a time switch (a one-off paint, not a per-frame loop). */
export const registerPaletteVars = () => {
  if (typeof CSS === 'undefined' || !('registerProperty' in CSS)) return
  for (const k of COLOR_KEYS) {
    try { CSS.registerProperty({ name: `--m-${k}`, syntax: '<color>', inherits: true, initialValue: '#000' }) } catch { /* already registered (HMR) */ }
  }
  for (const k of NUMBER_KEYS) {
    try { CSS.registerProperty({ name: `--m-${k}`, syntax: '<number>', inherits: true, initialValue: '0' }) } catch { /* already registered */ }
  }
}
export const paletteTransition = [...COLOR_KEYS, ...NUMBER_KEYS].map((k) => `--m-${k} 1.4s ease`).join(', ')

/** Clock hours → time of day. */
export const timeFromClock = (d = new Date()): TimeOfDay => {
  const h = d.getHours() + d.getMinutes() / 60
  return h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night'
}

// ---- contrast helpers (used by the palette test) ----
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
export const luminance = (c: string) => { const [r, g, b] = hex(c).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
export const mix = (a: string, b: string, t: number) =>
  '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')
/** Sky colour at vertical position y (0 = top, 1 = bottom). */
export const skyAt = (s: Sky, y: number) => (y <= s.midAt ? mix(s.top, s.mid, y / s.midAt) : mix(s.mid, s.bot, (y - s.midAt) / (1 - s.midAt)))
