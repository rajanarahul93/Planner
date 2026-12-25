import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import { BACKUP_APP, parseBackup } from '../lib/backup'

const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8')
/** The body of each `function name(...) { ... }` in the rules, by name (helpers have one-line bodies). */
const blocks = Object.fromEntries([...rules.matchAll(/function (\w+)\([^)]*\) \{\n([\s\S]*?)\n {6}\}|function (\w+)\([^)]*\) \{(.*)\}$/gm)]
  .map((m) => [m[1] ?? m[3], m[2] ?? m[4]]))

describe('every limit in firestore.rules is one of the app\'s', () => {
  it('field limits match LIMITS, table by table', () => {
    const seen: string[] = []
    for (const [table, body] of Object.entries(blocks)) {
      for (const m of body.matchAll(/(?:str|list|map)\([dr], '(\w+)', (\d+)\)/g)) {
        const want = (LIMITS as unknown as Record<string, Record<string, number>>)[table]?.[m[1]]
        expect(Number(m[2]), `${table}.${m[1]}`).toBe(want)
        seen.push(`${table}.${m[1]}`)
      }
    }
    // and every field limit in LIMITS is used by the rules
    const all = Object.entries(LIMITS).flatMap(([t, v]) => (typeof v === 'object' ? Object.keys(v).map((f) => `${t}.${f}`) : []))
    expect(all.filter((k) => !seen.includes(k)).sort()).toEqual(['prefs.chips'])
  })
  it('the other sizes are the key, field, chip and photo limits', () => {
    const sizes = [...rules.matchAll(/size\(\) <= (\d+)/g)].map((m) => Number(m[1]))
    expect(sizes.length).toBeGreaterThan(0)
    for (const n of sizes) expect([LIMITS.key, LIMITS.fields, LIMITS.prefs.chips, LIMITS.photo]).toContain(n)
    expect(blocks.prefs).toContain(`size() <= ${LIMITS.prefs.chips}`)
    expect(blocks.photo).toContain(`size() <= ${LIMITS.photo}`)
    expect(blocks.row).toContain(`r.u.size() <= ${LIMITS.fields}`)
  })
})

describe('a backup can only bring in rows the cloud accepts', () => {
  const file = (tables: object) => JSON.stringify({ app: BACKUP_APP, format: 1, exported: '2026-12-25T00:00:00Z', settings: {}, tables })
  it('refuses text longer than the limit, and accepts it at the limit', () => {
    const at = parseBackup(file({ notes: [{ id: 'n', text: 'x'.repeat(LIMITS.notes.text), pinned: false, at: 1, updated: 1 }] }))
    expect(at.ok).toBe(true)
    const over = parseBackup(file({ notes: [{ id: 'n', text: 'x'.repeat(LIMITS.notes.text + 1), pinned: false, at: 1, updated: 1 }] }))
    expect(over).toEqual({ ok: false, error: expect.stringContaining('note 1 looks wrong: its text is longer than 4,000 characters') })
  })
  it('a journal page may be 100,000 characters, not more', () => {
    expect(parseBackup(file({ journal: [{ day: '2026-12-01', text: 'x'.repeat(100_000), good: [], updated: 1 }] })).ok).toBe(true)
    expect(parseBackup(file({ journal: [{ day: '2026-12-01', text: 'x'.repeat(100_001), good: [], updated: 1 }] })).ok).toBe(false)
  })
  it('goal steps and chips are counted', () => {
    const steps = Array.from({ length: 31 }, (_, i) => ({ id: `s${i}`, text: 'a', done: false }))
    expect(parseBackup(file({ goals: [{ id: 'g', title: 'G', steps, at: 1, order: 0 }] })).ok).toBe(false)
    expect(parseBackup(file({ prefs: [{ key: 'chips', value: Array(9).fill({ label: 'a', amount: 1, category: 'food' }) }] })).ok).toBe(false)
    expect(parseBackup(file({ prefs: [{ key: 'chips', value: Array(8).fill({ label: 'a', amount: 1, category: 'food' }) }] })).ok).toBe(true)
  })
})
