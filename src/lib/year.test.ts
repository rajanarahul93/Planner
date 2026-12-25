import { describe, expect, it } from 'vitest'
import { growTree, isLeap, treeAt, TREE_DAYS, yearDays, yearStats } from './year'
import type { Data } from './review'

describe('year view', () => {
  it('counts 365 days, 366 in leap years, including century rules', () => {
    expect(yearDays(2025)).toHaveLength(365)
    expect(yearDays(2024)).toHaveLength(366)
    expect(yearDays(2024)).toContain('2024-02-29')
    expect(yearDays(2100)).toHaveLength(365)
    expect(yearDays(2000)).toHaveLength(366)
    expect([1900, 2000, 2023, 2028].map(isLeap)).toEqual([false, true, false, true])
    expect(yearDays(2026).at(-1)).toBe('2026-12-31')
  })

  it('a day counts once one habit is done; future days count nothing', () => {
    const h = { id: 'h', name: 'Stretch', icon: 'x', color: 'sage', type: 'check', target: 1, archived: false } as Data['habits'][number]
    const g = { ...h, id: 'g', name: 'Water', type: 'count', target: 8 } as Data['habits'][number]
    const entries = {
      'h|2026-03-01': { id: 'h|2026-03-01', habitId: 'h', day: '2026-03-01', value: 1 },
      'g|2026-03-02': { id: 'g|2026-03-02', habitId: 'g', day: '2026-03-02', value: 3 }, // not reached
      'h|2026-12-30': { id: 'h|2026-12-30', habitId: 'h', day: '2026-12-30', value: 1 }, // after today
    }
    const d: Data = { habits: [h, g], entries, timers: {}, moods: {}, sleep: {}, books: {}, expenses: {}, plans: {}, journal: { '2026-03-01': { day: '2026-03-01', text: 'hi', good: [], updated: 0 } as never } }
    const s = yearStats(d, 2026, '2026-12-25')
    expect(s.shown).toBe(1)
    expect(s.days.find((x) => x.day === '2026-03-01')).toMatchObject({ done: 1, total: 2 })
    expect(s.journal).toBe(1)
  })

  it('the tree grows one piece per day shown up, and every piece sits on a branch already showing', () => {
    const { branches, buds } = growTree()
    expect(buds).toHaveLength(TREE_DAYS)
    expect(buds.map((b) => b.at)).toEqual(Array.from({ length: TREE_DAYS }, (_, i) => i + 1))
    for (const b of buds) expect(branches[b.branch].at).toBeLessThanOrEqual(b.at)
    for (const b of branches) if (b.parent >= 0) expect(branches[b.parent].at).toBeLessThanOrEqual(b.at)
    expect(buds.filter((b) => b.at <= 150).some((b) => b.kind === 'blossom')).toBe(false) // leaves come first
    expect(buds.filter((b) => b.kind === 'blossom').length).toBeGreaterThan(60)
  })

  it('the bare sapling is a stem with two twigs and no leaves; each day adds exactly one leaf or blossom', () => {
    const tree = growTree()
    const zero = treeAt(tree, 0)
    expect(zero.branches).toHaveLength(3)
    expect(zero.buds).toHaveLength(0)
    for (const n of [1, 2, 100, 364]) expect(treeAt(tree, n + 1).buds.length - treeAt(tree, n).buds.length).toBe(1)
    // twigs start small and grow, and children start where their parent ends
    const [trunk, twig] = treeAt(tree, 0).branches
    expect(Math.hypot(twig.x2 - twig.x1, twig.y2 - twig.y1)).toBeLessThan(Math.hypot(trunk.x2 - trunk.x1, trunk.y2 - trunk.y1) * 0.4)
    const full = treeAt(tree, 365)
    for (const b of full.branches) if (b.parent >= 0) {
      const p = full.branches.find((x) => x.id === b.parent)!
      expect([b.x1, b.y1]).toEqual([p.x2, p.y2])
    }
  })
})
