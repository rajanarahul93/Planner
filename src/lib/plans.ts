import type { DayKey } from './day'

/** A calendar event, or a task. Tasks without a start sit in the calendar's tray; given a slot, they show in the day. */
export interface Plan {
  id: string
  kind: 'event' | 'task'
  title: string
  day?: DayKey
  /** minutes from the day's midnight; end may run past 24:00 into the next day */
  start?: number
  end?: number
  done?: boolean
  at: number
  /** a goal step sent to the calendar: finishing either finishes both */
  goalId?: string
  stepId?: string
}
export interface Note { id: string; text: string; pinned: boolean; at: number; updated: number }
/** `ticked`: writing this page ticked the Journal habit, so clearing the page unticks it. */
export interface JournalRow { day: DayKey; text: string; good: string[]; updated: number; ticked?: boolean }
/** A weekly reset, keyed by the Monday of its week. `step` is where to resume (0-3); `done` once finished. */
export interface ResetRow { week: DayKey; step: number; well: string; wait: string[]; next: string; moved: Record<string, 'move' | 'keep' | 'drop'>; done?: number; updated: number }
export interface GoalStep { id: string; text: string; done: boolean; planId?: string }
/** `visionId`: a vision board polaroid that shows this goal's progress. */
export interface Goal { id: string; title: string; target?: DayKey; steps: GoalStep[]; at: number; order: number; visionId?: string }

/** Progress from the steps, 0..100. */
export const goalProgress = (g: Pick<Goal, 'steps'>) => (g.steps.length ? Math.round((g.steps.filter((s) => s.done).length / g.steps.length) * 100) : 0)

export const DAY_MIN = 24 * 60
export const SLOT = 15 // minutes the calendar snaps to
export const MIN_LEN = 15

/** Keep a plan's times inside one day's start (it may end up to 24 hours later) and at least 15 minutes long. */
export const clampTimes = (start: number, end: number) => {
  const s = Math.max(0, Math.min(DAY_MIN - SLOT, Math.round(start)))
  const e = Math.max(s + MIN_LEN, Math.min(s + DAY_MIN, Math.round(end)))
  return { start: s, end: e }
}
export const clock = (min: number) => {
  const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN
  const h = Math.floor(m / 60)
  return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`
}

/** The Monday on or before a day (weeks start on Monday). */
export const weekStart = (day: DayKey) => {
  const [y, m, d] = day.split('-').map(Number)
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7
  const x = new Date(y, m - 1, d - dow)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

export interface Block { plan: Plan; start: number; end: number; /** the part after midnight of a plan from the day before */ cont: boolean }

/** What shows in one day's column: its own plans, plus the tail of any from the day before that ran past midnight. */
export const blocksFor = (day: DayKey, prev: DayKey, plans: Plan[]): Block[] => {
  const out: Block[] = []
  for (const p of plans) {
    if (p.start == null || p.end == null) continue
    if (p.day === day) out.push({ plan: p, start: p.start, end: Math.min(p.end, DAY_MIN), cont: false })
    else if (p.day === prev && p.end > DAY_MIN) out.push({ plan: p, start: 0, end: p.end - DAY_MIN, cont: true })
  }
  return out.sort((a, b) => a.start - b.start || b.end - a.end)
}

/** Overlapping blocks sit side by side: each gets a column and the column count of its cluster. */
export const layoutDay = (blocks: { start: number; end: number }[]) => {
  const out = blocks.map(() => ({ col: 0, cols: 1 }))
  const order = blocks.map((_, i) => i).sort((a, b) => blocks[a].start - blocks[b].start || blocks[b].end - blocks[a].end)
  let cluster: number[] = [], colEnds: number[] = [], clusterEnd = -1
  const close = () => { for (const i of cluster) out[i].cols = colEnds.length; cluster = []; colEnds = [] }
  for (const i of order) {
    const b = blocks[i]
    if (b.start >= clusterEnd) close()
    let col = colEnds.findIndex((e) => e <= b.start)
    if (col < 0) { col = colEnds.length; colEnds.push(b.end) } else colEnds[col] = b.end
    out[i].col = col
    cluster.push(i)
    clusterEnd = Math.max(b.start >= clusterEnd ? -1 : clusterEnd, b.end)
  }
  close()
  return out
}
