import Dexie, { type Table, type Transaction } from 'dexie'
import type { Entry, Habit } from './lib/habits'
import type { Book } from './lib/library'
import type { Expense } from './lib/money'
import type { Goal, JournalRow, Note, Plan, ResetRow } from './lib/plans'
import type { PhotoRow, VisionItem } from './lib/vision'
import type { MoodRow, SleepRow } from './lib/wellbeing'

export interface TimerRow { habitId: string; startedAt: number }
export interface SettingRow { key: string; value: unknown }

/** Upgrades give older habits their card roles (first match each): water and meditate in v2, read in v3, journal in v5. */
export const assignRoles = (h: Habit, taken: Set<string>) => {
  if (h.role) { taken.add(h.role); return }
  const role = h.type === 'count' && /water/i.test(h.name) ? 'water'
    : h.type === 'timer' && /meditat/i.test(h.name) ? 'meditate'
    : h.type === 'count' && /read/i.test(h.name) ? 'read'
    : h.type === 'check' && /journal/i.test(h.name) ? 'journal' : undefined
  if (role && !taken.has(role)) { h.role = role; taken.add(role) }
}

export class HearthDB extends Dexie {
  habits!: Table<Habit, string>
  entries!: Table<Entry, string>
  timers!: Table<TimerRow, string>
  settings!: Table<SettingRow, string>
  sleep!: Table<SleepRow, string>
  moods!: Table<MoodRow, string>
  books!: Table<Book, string>
  expenses!: Table<Expense, string>
  vision!: Table<VisionItem, string>
  photos!: Table<PhotoRow, string>
  prefs!: Table<SettingRow, string>
  plans!: Table<Plan, string>
  notes!: Table<Note, string>
  journal!: Table<JournalRow, string>
  goals!: Table<Goal, string>
  resets!: Table<ResetRow, string>
  constructor(name = 'hearthbloom') {
    super(name)
    this.version(1).stores({
      habits: 'id, order',
      entries: 'id, habitId, day',
      timers: 'habitId',
      settings: 'key',
    })
    // New tables only; existing tables and rows are kept as they are.
    const roles = async (tx: Transaction) => {
      const taken = new Set<string>()
      const habits = await tx.table<Habit>('habits').orderBy('order').toArray()
      for (const h of habits) assignRoles(h, taken)
      await tx.table('habits').bulkPut(habits)
    }
    this.version(2).stores({ sleep: 'day', moods: 'day' }).upgrade(roles)
    // Phase 3: library, money, vision board. prefs holds undoable values (budgets, goal, current book, currency).
    this.version(3).stores({ books: 'id, status', expenses: 'id, month', vision: 'id, order', photos: 'id', prefs: 'key' }).upgrade(roles)
    // Phase 4: calendar plans and tasks, notes, journal, goals. New tables only.
    this.version(4).stores({ plans: 'id, day', notes: 'id', journal: 'day', goals: 'id' })
    // Phase 4, later: weekly resets; the Journal habit gets its role so writing a page ticks it.
    this.version(5).stores({ resets: 'week' }).upgrade(roles)
  }
}

/** What still has to go up for one row (key `table~key`): edited fields with their edit times, a delete, count changes. */
export interface OutRow {
  k: string
  /** field path -> when it was edited, on the server's clock */
  f: Record<string, number>
  del?: boolean
  /** bumped on every local change, so a confirmed upload only clears what it actually sent */
  v: number
  /** the change it was last part of: rows changed together upload together */
  grp: number
  /** refused by the cloud: kept here, not retried until the row changes again */
  aside?: string
}
/** What this device last knew of a row in the cloud. */
export interface SyncMeta {
  k: string
  g: number
  x?: boolean
  /** the cloud has (or had) this row */
  c?: boolean
  /** field path -> edit time, as the cloud has it */
  u: Record<string, number>
  /** count shares by device, and timer sessions (habit logs only) */
  n?: Record<string, number>
  s?: Record<string, number>
  /** the journal text the cloud had when this device last saw it */
  jb?: string
}

/**
 * The database for one signed-in account. The same tables, plus what sync needs. The device's own
 * database (`hearthbloom`) stays at version 5, so an older build can always open it after a rollback.
 */
export class AccountDB extends HearthDB {
  outbox!: Table<OutRow, string>
  syncmeta!: Table<SyncMeta, string>
  syncstate!: Table<SettingRow, string>
  constructor(name: string) {
    super(name)
    this.version(6).stores({ outbox: 'k', syncmeta: 'k', syncstate: 'key' })
  }
}
export const accountDbName = (uid: string) => `hearthbloom-u-${uid}`

/** The account signed in on this device (sync builds only), read before anything loads. */
export interface Account { uid: string; email: string; name?: string; /** chose "keep the account's": this device's own data stayed apart */ kept?: boolean }
export const ACCOUNT = 'hearthbloom-account'
export const savedAccount = (): Account | null => {
  if (!import.meta.env.VITE_SYNC) return null
  try { return JSON.parse(localStorage.getItem(ACCOUNT) ?? 'null') } catch { return null }
}
export const saveAccount = (a: Account | null) => (a ? localStorage.setItem(ACCOUNT, JSON.stringify(a)) : localStorage.removeItem(ACCOUNT))

/** The database in use: the device's own, or a signed-in account's. Reassigned only by useDb. */
const signedIn = typeof localStorage === 'undefined' ? null : savedAccount()
export let db: HearthDB = signedIn ? new AccountDB(accountDbName(signedIn.uid)) : new HearthDB()
export const useDb = (next: HearthDB) => { db.close(); db = next }
