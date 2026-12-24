import { addDays, splitByDay, type DayKey } from './day'

export type HabitType = 'check' | 'count' | 'timer'

export interface Habit {
  id: string
  name: string
  icon: string
  color: string // a palette key from HABIT_COLORS
  type: HabitType
  /** check: 1, count: units, timer: minutes */
  target: number
  unit?: string
  order: number
  archived: boolean
  /** Habits a card logs into (the water card, breathe, the library). Kept across renames. */
  role?: 'water' | 'meditate' | 'read' | 'journal'
}

/** One row per habit per local day. value: check 0|1, count n, timer seconds. */
export interface Entry {
  id: string
  habitId: string
  day: DayKey
  value: number
}

/** Running timers: habitId -> start timestamp (epoch ms). Elapsed time is always derived from it. */
export type Timers = Record<string, number>

export const entryId = (habitId: string, day: DayKey) => `${habitId}|${day}`

export const goal = (h: Habit) => (h.type === 'timer' ? h.target * 60 : h.type === 'check' ? 1 : h.target)

/** Stored value plus the part of a running timer that falls on `day`. */
export const valueOn = (h: Habit, day: DayKey, entries: Record<string, Entry>, timers: Timers, now = Date.now()) => {
  const stored = entries[entryId(h.id, day)]?.value ?? 0
  const start = timers[h.id]
  return start == null ? stored : stored + (splitByDay(start, now)[day] ?? 0)
}

export const progress = (h: Habit, value: number) => Math.max(0, Math.min(1, value / goal(h)))

export type Stage = 'bud' | 'half' | 'bloom'
export const stage = (p: number): Stage => (p >= 1 ? 'bloom' : p > 0 ? 'half' : 'bud')

const done = (h: Habit, day: DayKey, entries: Record<string, Entry>, timers: Timers, now: number) =>
  progress(h, valueOn(h, day, entries, timers, now)) >= 1

// shortcut: streaks walk back day by day, O(streak length) per habit; fine for years of data, cache if it ever shows in a profile.
const walk = (today: DayKey, isDone: (d: DayKey) => boolean) => {
  let d = isDone(today) ? today : addDays(today, -1) // today still counts as "in progress"
  let n = 0
  while (isDone(d)) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** Stand-in streak (phase 5 adds rest days): consecutive completed days, today optional. */
export const habitStreak = (h: Habit, today: DayKey, entries: Record<string, Entry>, timers: Timers, now = Date.now()) =>
  walk(today, (d) => done(h, d, entries, timers, now))

/** Days in a row with at least one habit completed. */
export const dayStreak = (habits: Habit[], today: DayKey, entries: Record<string, Entry>, timers: Timers, now = Date.now()) =>
  walk(today, (d) => habits.some((h) => done(h, d, entries, timers, now)))

export const XP_PER_COMPLETION = 10
export const xpOn = (habits: Habit[], day: DayKey, entries: Record<string, Entry>, timers: Timers, now = Date.now()) =>
  habits.filter((h) => done(h, day, entries, timers, now)).length * XP_PER_COMPLETION

export const formatValue = (h: Habit, v: number) => {
  if (h.type === 'check') return v >= 1 ? 'Done' : 'Not yet'
  if (h.type === 'count') return `${Math.floor(v)} / ${h.target}${h.unit ? ` ${h.unit}` : ''}`
  const s = Math.floor(v)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} / ${h.target} min`
}

// petal: bloom colour, saturated (or near-white for sage) so blooms read against green hills at any time of day.
export const HABIT_COLORS: Record<string, { tint: string; fill: string; petal: string; ink: string }> = {
  sky: { tint: '#e3eef4', fill: '#a9cfe2', petal: '#3f98e0', ink: '#1f4a5e' },
  rose: { tint: '#f7e4e4', fill: '#eeb7b4', petal: '#ea5a82', ink: '#6b2a31' },
  sun: { tint: '#f8edd5', fill: '#f2d08e', petal: '#f7a21e', ink: '#6a4610' },
  sage: { tint: '#e6eedf', fill: '#bcd3a9', petal: '#f3f8de', ink: '#2f4a22' },
  lilac: { tint: '#ece6f3', fill: '#cbbbe3', petal: '#9562e0', ink: '#43306a' },
  peach: { tint: '#f8e7dc', fill: '#f1c1a1', petal: '#f2763c', ink: '#6b3416' },
}

export const STARTER_HABITS: Omit<Habit, 'id' | 'order'>[] = [
  { name: 'Drink water', icon: 'glass-water', color: 'sky', type: 'count', target: 8, unit: 'glasses', archived: false, role: 'water' },
  { name: 'Read', icon: 'book-open', color: 'peach', type: 'count', target: 20, unit: 'pages', archived: false, role: 'read' },
  { name: 'Meditate', icon: 'flower', color: 'lilac', type: 'timer', target: 10, archived: false, role: 'meditate' },
  { name: 'Stretch', icon: 'person-standing', color: 'sage', type: 'check', target: 1, archived: false },
  { name: 'Journal', icon: 'notebook-pen', color: 'rose', type: 'check', target: 1, archived: false, role: 'journal' },
]
