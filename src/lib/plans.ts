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
}
export interface Note { id: string; text: string; pinned: boolean; at: number; updated: number }
export interface JournalRow { day: DayKey; text: string; good: string[]; updated: number }
export interface GoalStep { id: string; text: string; done: boolean }
export interface Goal { id: string; title: string; target?: DayKey; steps: GoalStep[]; at: number; order: number }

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
