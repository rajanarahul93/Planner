import Dexie, { type Table } from 'dexie'
import type { Entry, Habit } from './lib/habits'
import type { MoodRow, SleepRow } from './lib/wellbeing'

export interface TimerRow { habitId: string; startedAt: number }
export interface SettingRow { key: string; value: unknown }

/** v1 → v2: give the phase 1 water and meditate habits their card roles (first match each). */
export const assignRoles = (h: Habit, taken: Set<string>) => {
  if (h.role) { taken.add(h.role); return }
  const role = h.type === 'count' && /water/i.test(h.name) ? 'water' : h.type === 'timer' && /meditat/i.test(h.name) ? 'meditate' : undefined
  if (role && !taken.has(role)) { h.role = role; taken.add(role) }
}

export class HearthDB extends Dexie {
  habits!: Table<Habit, string>
  entries!: Table<Entry, string>
  timers!: Table<TimerRow, string>
  settings!: Table<SettingRow, string>
  sleep!: Table<SleepRow, string>
  moods!: Table<MoodRow, string>
  constructor(name = 'hearthbloom') {
    super(name)
    this.version(1).stores({
      habits: 'id, order',
      entries: 'id, habitId, day',
      timers: 'habitId',
      settings: 'key',
    })
    // New tables only; existing tables and rows are kept as they are.
    this.version(2).stores({ sleep: 'day', moods: 'day' }).upgrade(async (tx) => {
      const taken = new Set<string>()
      const habits = await tx.table<Habit>('habits').orderBy('order').toArray()
      for (const h of habits) assignRoles(h, taken)
      await tx.table('habits').bulkPut(habits)
    })
  }
}

export const db = new HearthDB()
