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
  /** tasks only */
  note?: string
  repeat?: Repeat
  /** position within its To-do section; lower first */
  order?: number
  /** a ticked repeating task points at the one it made, so ticking again never makes a second */
  nextId?: string
  doneAt?: number
  /** monthly repeats: the day of the month they were first set for */
  dom?: number
}
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly'
export const REPEATS: { v: Repeat; label: string }[] = [
  { v: 'daily', label: 'Every day' }, { v: 'weekdays', label: 'Weekdays' }, { v: 'weekly', label: 'Every week' }, { v: 'monthly', label: 'Every month' },
]
export const repeatLabel = (r?: Repeat) => REPEATS.find((x) => x.v === r)?.label

const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** The day after `day` that the repeat lands on. Monthly keeps the day of the month, or the month's last day (31 Jan → 28 Feb → 31 Mar). */
const stepRepeat = (day: DayKey, r: Repeat, dom: number): DayKey => {
  const [y, m, d] = day.split('-').map(Number)
  if (r === 'monthly') return keyOf(new Date(y, m, Math.min(dom, new Date(y, m + 1, 0).getDate())))
  const x = new Date(y, m - 1, d + (r === 'weekly' ? 7 : 1))
  if (r === 'weekdays') while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1)
  return keyOf(x)
}
/** When a repeating task comes back after being ticked: its next day that is after today too, so a late tick never leaves a pile of overdue copies. */
export const nextRepeat = (day: DayKey, r: Repeat, today: DayKey, dom = Number(day.slice(8))) => {
  let n = stepRepeat(day, r, dom)
  for (let i = 0; n <= today && i < 5000; i++) n = stepRepeat(n, r, dom)
  return n
}

export interface TaskSections { overdue: Plan[]; today: Plan[]; upcoming: Plan[]; none: Plan[]; done: Plan[] }
const byOrder = (a: Plan, b: Plan) => (a.order ?? Infinity) - (b.order ?? Infinity) || (a.day ?? '').localeCompare(b.day ?? '') || (a.start ?? -1) - (b.start ?? -1) || a.at - b.at
/** Every task, sorted into the To-do sections. */
export const taskSections = (plans: Record<string, Plan>, today: DayKey): TaskSections => {
  const out: TaskSections = { overdue: [], today: [], upcoming: [], none: [], done: [] }
  for (const p of Object.values(plans)) {
    if (p.kind !== 'task') continue
    out[p.done ? 'done' : !p.day ? 'none' : p.day < today ? 'overdue' : p.day === today ? 'today' : 'upcoming'].push(p)
  }
  out.overdue.sort(byOrder); out.today.sort(byOrder); out.none.sort(byOrder)
  out.upcoming.sort((a, b) => a.day!.localeCompare(b.day!) || byOrder(a, b))
  out.done.sort((a, b) => (b.doneAt ?? b.at) - (a.doneAt ?? a.at))
  return out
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
