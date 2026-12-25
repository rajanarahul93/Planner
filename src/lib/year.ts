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

export interface Branch { id: number; a: number; len: number; bend: number; w: number; depth: number; parent: number; at: number }
/** t: how far along its branch; off: sideways from it, in tree units. */
export interface Bud { kind: 'leaf' | 'blossom'; t: number; off: number; r: number; rot: number; branch: number; at: number; tone: number }

export const TREE_DAYS = 365

export function growTree(seed = 11) {
  let s = seed
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const branches: Branch[] = []
  const grow = (a: number, len: number, w: number, depth: number, parent: number) => {
    const id = branches.length
    branches.push({ id, a, len, bend: depth ? (rnd() - 0.5) * 0.3 : 0.12, w, depth, parent, at: Infinity })
    if (depth === 5) return
    const spread = 0.34 + rnd() * 0.22
    const lean = (rnd() - 0.5) * 0.24
    for (const side of [-1, 1]) grow(a + side * spread + lean, len * (0.7 + rnd() * 0.12), w * 0.66, depth + 1, id)
  }
  grow(0.04, 92, 15, 0, -1)

  const buds: Bud[] = []
  const along = (b: Branch, kind: Bud['kind']): Bud =>
    ({ kind, t: 0.35 + rnd() * 0.65, off: (rnd() - 0.5) * 22, r: kind === 'leaf' ? 6 + rnd() * 4 : 5 + rnd() * 2.5, rot: rnd() * 360, branch: b.id, at: 0, tone: rnd() })
  const keyed: { bud: Bud; key: number }[] = []
  for (const b of branches) if (b.depth >= 2) for (let i = 0; i < b.depth; i++) keyed.push({ bud: along(b, 'leaf'), key: b.depth + rnd() * 2 })
  const tips = branches.filter((b) => b.depth >= 4)
  for (let i = 0; keyed.length < TREE_DAYS; i++) keyed.push({ bud: along(tips[i % tips.length], 'blossom'), key: 6 + rnd() * 2.6 })
  keyed.sort((a, b) => a.key - b.key)
  keyed.forEach((k, i) => { k.bud.at = i + 1; buds.push(k.bud) })
  // a branch shows from its first bud (its own or further out); the sapling's trunk and two twigs from the start
  for (const bud of buds) for (let id = bud.branch; id >= 0 && branches[id].at > bud.at; id = branches[id].parent) branches[id].at = bud.at
  for (const b of branches) if (b.depth <= 1) b.at = 0
  return { branches, buds }
}

/**
 * The tree as it stands after `n` days: each branch starts short and reaches full length over the weeks after it
 * appears, so the sapling is a curved stem with two small twigs. Branches come out as quadratic curves (x1 y1, cx cy, x2 y2).
 */
export function treeAt(tree: ReturnType<typeof growTree>, n: number) {
  const ends: { x: number; y: number }[] = []
  const thin = 0.5 + 0.5 * Math.sqrt(Math.min(n, TREE_DAYS) / TREE_DAYS) // a young trunk is slender
  const branches = tree.branches.filter((b) => b.at <= n).map((b) => {
    const start = b.parent < 0 ? { x: 0, y: 0 } : ends[b.parent]
    const len = b.len * (b.depth === 0 ? 1 : Math.min(1, 0.45 + (n - b.at) / 50))
    const x2 = start.x + Math.sin(b.a) * len, y2 = start.y - Math.cos(b.a) * len
    const cx = (start.x + x2) / 2 + Math.cos(b.a) * b.bend * len, cy = (start.y + y2) / 2 + Math.sin(b.a) * b.bend * len
    ends[b.id] = { x: x2, y: y2 }
    return { ...b, w: b.w * thin, x1: start.x, y1: start.y, cx, cy, x2, y2 }
  })
  const byId = new Map(branches.map((b) => [b.id, b]))
  const buds = tree.buds.filter((b) => b.at <= n).map((bud) => {
    const b = byId.get(bud.branch)!
    const t = bud.t, u = 1 - t
    // point on the curve, then sideways along its normal
    const x = u * u * b.x1 + 2 * u * t * b.cx + t * t * b.x2, y = u * u * b.y1 + 2 * u * t * b.cy + t * t * b.y2
    const dx = 2 * u * (b.cx - b.x1) + 2 * t * (b.x2 - b.cx), dy = 2 * u * (b.cy - b.y1) + 2 * t * (b.y2 - b.cy), m = Math.hypot(dx, dy) || 1
    return { ...bud, x: x - (dy / m) * bud.off, y: y + (dx / m) * bud.off }
  })
  return { branches, buds }
}
