// How each table's rows look in the cloud. A row is `d`: its fields without its key (the key is in the
// document id). Fields merge one by one, so `flat` names each mergeable part: a top-level field, or one
// step of a goal (`steps.{id}`), so two devices ticking different steps never overwrite each other.
import type { Goal, GoalStep } from '../lib/plans'

/** Synced tables and the field that names a row. Photos sync separately (their own collection). */
export const SYNC_TABLES = {
  habits: 'id', entries: 'id', timers: 'habitId', sleep: 'day', moods: 'day', books: 'id', expenses: 'id', vision: 'id',
  prefs: 'key', plans: 'id', notes: 'id', journal: 'day', goals: 'id', resets: 'week', settings: 'key',
} as const
export type SyncTable = keyof typeof SYNC_TABLES
export const isSyncTable = (t: string): t is SyncTable => t in SYNC_TABLES
export type Row = Record<string, unknown>
export type Fields = Record<string, unknown>

/** The name and time of day are shared; reduce motion and the last backup stay on each device. */
export const SHARED_SETTINGS = ['name', 'time'] as const

const clean = (o: Row) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

/** A local row as the cloud's `d`. */
export function toCloud(t: SyncTable, row: Row): Fields {
  const { [SYNC_TABLES[t]]: _key, ...rest } = row
  if (t === 'settings') return clean(Object.fromEntries(SHARED_SETTINGS.map((f) => [f, (row.value as Row | undefined)?.[f]])))
  if (t === 'goals') {
    const steps = (row as unknown as Goal).steps ?? []
    return clean({ ...rest, steps: Object.fromEntries(steps.map((s, i) => [s.id, clean({ text: s.text, done: s.done, planId: s.planId, i })])) })
  }
  return clean(rest)
}

/** The cloud's `d` as a local row. `prev` is what this device holds, for the parts that never sync. */
export function fromCloud(t: SyncTable, k: string, d: Fields, prev?: Row | null): Row {
  if (t === 'settings') return { key: 'settings', value: { ...(prev?.value as Row | undefined), ...d } }
  if (t === 'goals') {
    const steps = Object.entries((d.steps ?? {}) as Record<string, Row>)
      .sort(([a, x], [b, y]) => Number(x.i ?? 0) - Number(y.i ?? 0) || a.localeCompare(b))
      .map(([id, s]) => clean({ id, text: s.text, done: s.done, planId: s.planId }) as unknown as GoalStep)
    return { ...d, steps, [SYNC_TABLES[t]]: k }
  }
  return { ...d, [SYNC_TABLES[t]]: k }
}

/** Every mergeable part of `d`, by path. */
export function flat(t: SyncTable, d: Fields): Fields {
  if (t !== 'goals') return { ...d }
  const { steps, ...rest } = d
  const out: Fields = { ...rest }
  for (const [id, s] of Object.entries((steps ?? {}) as Row)) out[`steps.${id}`] = s
  return out
}
export function unflat(t: SyncTable, f: Fields): Fields {
  if (t !== 'goals') return { ...f }
  const out: Fields = {}
  const steps: Row = {}
  for (const [p, v] of Object.entries(f)) p.startsWith('steps.') ? (steps[p.slice(6)] = v) : (out[p] = v)
  return { ...out, steps }
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Parts that differ between two rows (as `flat` names them). */
export function changed(t: SyncTable, before: Row | null, after: Row | null): string[] {
  const a = before ? flat(t, toCloud(t, before)) : {}
  const b = after ? flat(t, toCloud(t, after)) : {}
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => !same(a[p], b[p]))
}

/** Plain words for a row, for messages ("the note "Buy oats…""). */
export function describe(t: SyncTable, row: Row | null | undefined): string {
  const r = row ?? {}
  const text = (r.title ?? r.name ?? r.label ?? r.text) as string | undefined
  const short = text ? `"${text.length > 30 ? `${text.slice(0, 30)}…` : text}"` : ''
  const what: Record<SyncTable, string> = {
    habits: 'the habit', entries: 'a habit log', timers: 'a running timer', sleep: 'a night of sleep', moods: 'a mood', books: 'the book',
    expenses: 'the expense', vision: 'the polaroid', prefs: 'a setting', plans: 'the task', notes: 'the note', journal: 'the journal page',
    goals: 'the goal', resets: 'a weekly reset', settings: 'your name and time of day',
  }
  const day = t === 'journal' || t === 'sleep' || t === 'moods' ? ` for ${String(r.day ?? '')}` : ''
  return `${what[t]}${short ? ` ${short}` : ''}${day}`
}
