import { describe, expect, it } from 'vitest'
import { contrast, mix, PALETTE, SKY, skyAt } from './palette'
import { glowAtText, MOON_GLOW, SUN_GLOW } from './sky'

// The greeting sits in the top half of the banner (mobile is the tallest case), over sky and drifting clouds.
const HEADER_BAND = 0.5

describe('header text contrast (WCAG AA 4.5:1) in every time of day', () => {
  for (const t of ['dawn', 'day', 'dusk', 'night'] as const) {
    it(t, () => {
      const p = PALETTE[t]
      const backs = [p.cloud, p.cloudShade]
      // sky, and sky lit by the strongest sun/moon glow that can reach the text (the placer keeps the core away)
      const [glow, glowColor] = t === 'night' ? [glowAtText(MOON_GLOW), '#dce4ff'] : [glowAtText(SUN_GLOW), p.sun]
      for (let y = 0; y <= HEADER_BAND + 1e-9; y += 0.05) backs.push(skyAt(SKY[t], y), mix(skyAt(SKY[t], y), glowColor, glow))
      for (const ink of [p.ink, p.inkSoft]) {
        const worst = Math.min(...backs.map((b) => contrast(ink, b)))
        expect(worst, `${t} ${ink}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
