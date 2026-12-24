import Dexie, { type Table } from 'dexie'
import type { Entry, Habit } from './lib/habits'

export interface TimerRow { habitId: string; startedAt: number }
export interface SettingRow { key: string; value: unknown }

class HearthDB extends Dexie {
  habits!: Table<Habit, string>
  entries!: Table<Entry, string>
  timers!: Table<TimerRow, string>
  settings!: Table<SettingRow, string>
  constructor() {
    super('hearthbloom')
    this.version(1).stores({
      habits: 'id, order',
      entries: 'id, habitId, day',
      timers: 'habitId',
      settings: 'key',
    })
  }
}

export const db = new HearthDB()
