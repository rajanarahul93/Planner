import { addDays, type DayKey } from './day'
import { finishedIn } from './library'
import { doneOn, minutesOn, pagesOn, type Data } from './review'

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Every day of the year, 1 Jan to 31 Dec (366 in a leap year). */
export const yearDays = (y: number): DayKey[] => {
  const out: DayKey[] = []
  for (let d = `${y}-01-01`; d.startsWith(`${y}-`); d = addDays(d, 1)) out.push(d)
  return out
}

export interface YearDay { day: DayKey; done: number; total: number }

/** The year's days (shaded by habits completed of habits kept) and its totals. Days after `today` count nothing. */
export function yearStats(d: Data, y: number, today: DayKey, now = Date.now()) {
  const active = d.habits.filter((h) => !h.archived).length
  const days: YearDay[] = yearDays(y).map((day) => {
    const done = day <= today ? doneOn(d, day, now) : 0
    return { day, done, total: Math.max(done, active) }
  })
  const lived = days.filter((x) => x.day <= today).map((x) => x.day)
  return {
    days,
    shown: days.filter((x) => x.done > 0).length,
    pages: lived.reduce((n, x) => n + pagesOn(d.books, x), 0),
    minutes: lived.reduce((n, x) => n + minutesOn(d, x, now), 0),
    journal: Object.keys(d.journal).filter((k) => k.startsWith(`${y}-`) && d.journal[k].text?.trim()).length,
    books: finishedIn(Object.values(d.books), y).length,
  }
}

/** First year with anything logged, for browsing back. */
export const firstYear = (d: Pick<Data, 'entries' | 'journal' | 'books'>, fallback: number) => {
  const keys = [...Object.values(d.entries).map((e) => e.day), ...Object.keys(d.journal), ...Object.values(d.books).flatMap((b) => Object.keys(b.log))]
  return keys.length ? Math.min(fallback, ...keys.map((k) => Number(k.slice(0, 4))).filter((n) => n > 1900)) : fallback
}

/* ---------------- the tree ---------------- */
// One fixed tree, grown one piece per day shown up: 365 leaves and blossoms, each on a branch that appears
// with its first piece. Coordinates: base of the trunk at (0, 0), y up is negative.

export interface Branch { id: number; x1: number; y1: number; x2: number; y2: number; w: number; depth: number; parent: number; at: number }
export interface Bud { kind: 'leaf' | 'blossom'; x: number; y: number; r: number; rot: number; branch: number; at: number; tone: number }

export const TREE_DAYS = 365

export function growTree(seed = 11) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const branches: Branch[] = []
  const grow = (x: number, y: number, a: number, len: number, w: number, depth: number, parent: number) => {
    const x2 = x + Math.sin(a) * len, y2 = y - Math.cos(a) * len
    const id = branches.length
    branches.push({ id, x1: x, y1: y, x2, y2, w, depth, parent, at: Infinity })
    if (depth === 5) return
    const spread = 0.34 + rnd() * 0.22
    const lean = (rnd() - 0.5) * 0.24
    for (const side of [-1, 1]) grow(x2, y2, a + side * spread + lean, len * (0.7 + rnd() * 0.12), w * 0.66, depth + 1, id)
  }
  grow(0, 0, 0, 92, 15, 0, -1)

  const buds: Bud[] = []
  const along = (b: Branch, kind: Bud['kind']) => {
    const t = 0.35 + rnd() * 0.65
    const nx = -(b.y2 - b.y1), ny = b.x2 - b.x1, n = Math.hypot(nx, ny) || 1
    const off = (rnd() - 0.5) * 22
    return { kind, x: b.x1 + (b.x2 - b.x1) * t + (nx / n) * off, y: b.y1 + (b.y2 - b.y1) * t + (ny / n) * off, r: kind === 'leaf' ? 6 + rnd() * 4 : 5 + rnd() * 2.5, rot: rnd() * 360, branch: b.id, at: 0, tone: rnd() }
  }
  const keyed: { bud: Bud; key: number }[] = []
  for (const b of branches) if (b.depth >= 2) for (let i = 0; i < b.depth; i++) keyed.push({ bud: along(b, 'leaf'), key: b.depth + rnd() * 2 })
  const tips = branches.filter((b) => b.depth >= 4)
  for (let i = 0; keyed.length < TREE_DAYS; i++) keyed.push({ bud: along(tips[i % tips.length], 'blossom'), key: 6 + rnd() * 2.6 })
  keyed.sort((a, b) => a.key - b.key)
  keyed.forEach((k, i) => { k.bud.at = i + 1; buds.push(k.bud) })
  // a branch shows from its first bud (its own or further out), and the trunk from the start
  for (const bud of buds) for (let id = bud.branch; id >= 0 && branches[id].at > bud.at; id = branches[id].parent) branches[id].at = bud.at
  branches[0].at = 0
  return { branches, buds }
}
