import { addDays, type DayKey } from './day'
import { goal, valueOn, type Entry, type Habit, type Timers } from './habits'
import type { Book } from './library'
import type { Expense } from './money'
import type { JournalRow, Plan } from './plans'
import type { MoodRow, SleepRow } from './wellbeing'

export interface Data {
  habits: Habit[]; entries: Record<string, Entry>; timers: Timers; moods: Record<string, MoodRow>; sleep: Record<string, SleepRow>
  books: Record<string, Book>; expenses: Record<string, Expense>; plans: Record<string, Plan>; journal: Record<string, JournalRow>
}

/** Habits completed on a day (archived ones count for days already lived). */
export const doneOn = (d: Pick<Data, 'habits' | 'entries' | 'timers'>, day: DayKey, now = Date.now()) =>
  d.habits.filter((h) => valueOn(h, day, d.entries, d.timers, now) >= goal(h)).length

/** Pages read on a day, from every book's log. */
export const pagesOn = (books: Record<string, Book>, day: DayKey) => Object.values(books).reduce((n, b) => n + (b.log[day] ?? 0), 0)

/** Minutes on timer habits on a day. */
export const minutesOn = (d: Pick<Data, 'habits' | 'entries' | 'timers'>, day: DayKey, now = Date.now()) =>
  Math.floor(d.habits.filter((h) => h.type === 'timer').reduce((n, h) => n + valueOn(h, day, d.entries, d.timers, now), 0) / 60)

/** The week's real numbers, Monday `week` to Sunday. `days` counts only days up to `today`. */
export function weekSummary(d: Data, week: DayKey, today: DayKey, now = Date.now()) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((x) => x <= today)
  const end = addDays(week, 6)
  const moods = days.map((x) => d.moods[x]?.mood).filter((x): x is number => x != null)
  const sleeps = days.map((x) => d.sleep[x]?.minutes).filter((x): x is number => x != null)
  const habitDone = days.map((x) => doneOn(d, x, now))
  const tasks = Object.values(d.plans).filter((p) => p.kind === 'task')
  return {
    days: days.length,
    habitDays: habitDone.filter((n) => n > 0).length,
    habitsDone: habitDone.reduce((a, b) => a + b, 0),
    bestDay: habitDone.some((n) => n) ? days[habitDone.indexOf(Math.max(...habitDone))] : null,
    mood: moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
    moods: moods.length,
    sleep: sleeps.length ? Math.round(sleeps.reduce((a, b) => a + b, 0) / sleeps.length) : null,
    nights: sleeps.length,
    pages: days.reduce((n, x) => n + pagesOn(d.books, x), 0),
    minutes: days.reduce((n, x) => n + minutesOn(d, x, now), 0),
    spent: Object.values(d.expenses).filter((e) => e.day >= week && e.day <= end).reduce((n, e) => n + e.amount, 0),
    journal: days.filter((x) => d.journal[x]).length,
    finished: tasks.filter((p) => p.done && p.day && p.day >= week && p.day <= end),
    /** not done, and due this week or earlier, or waiting in the tray with no day */
    open: tasks.filter((p) => !p.done && (!p.day || p.day <= end)).sort((a, b) => (a.day ?? '9').localeCompare(b.day ?? '9') || a.at - b.at),
  }
}
export type WeekSummary = ReturnType<typeof weekSummary>

/** Enough logged to say something about the week, or a gentle "quiet week". */
export const littleData = (s: WeekSummary) => s.habitsDone + s.moods + s.nights + s.journal + s.finished.length + (s.pages ? 1 : 0) + (s.spent ? 1 : 0) < 3
