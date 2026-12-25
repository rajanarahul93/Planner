import { create } from 'zustand'
import type { Table } from 'dexie'
import { AccountDB, db, useDb, type HearthDB } from './db'
import { addDays, dayKey, parseDay, splitByDay } from './lib/day'
import { entryId, STARTER_HABITS, type Entry, type Habit, type Timers } from './lib/habits'
import { finishedIn, MAX_PAGES, movePages, type Book, type BookStatus } from './lib/library'
import { budgetFor, budgetKey, DEFAULT_CHIPS, formatMoney, MAX_AMOUNT, monthOf, type Chip, type Expense } from './lib/money'
import { BACKUP_TABLES, rowsOf, type Backup, type BackupTable } from './lib/backup'
import type { Capture } from './lib/capture'
import { clampTimes, goalProgress, nextRepeat, REPEATS, type Goal, type JournalRow, type Note, type Plan, type ResetRow } from './lib/plans'
import type { PhotoRow, VisionItem } from './lib/vision'
import type { MoodRow, SleepRow } from './lib/wellbeing'
import { count } from './lib/text'

/**
 * Sync, when an account is signed in: `record` runs inside the same database step as every change
 * (so nothing is saved without its upload), and `settings` when the name or time of day changes.
 */
export interface SyncHook {
  tables: string[]
  record: (p: Patch, before: Patch) => Promise<void>
  settings: (now: Pick<Settings, 'name' | 'time'>, before: Pick<Settings, 'name' | 'time'>) => Promise<void>
}
let hook: SyncHook | null = null
export const setSyncHook = (h: SyncHook | null) => { hook = h }
/** Loading waits for this, so a signed-in account records its changes from the first one. */
let syncReady: Promise<unknown> = Promise.resolve()
export const waitForSync = (p: Promise<unknown>) => { syncReady = p.catch(console.error) }

/** The next copy of a repeating task has an id made from this one's, so two devices ticking the same task make the same next task. */
export const nextTaskId = (id: string) => { const m = /^(.*):(\d+)$/.exec(id); return m ? `${m[1]}:${Number(m[2]) + 1}` : `${id}:2` }

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
/** Device preferences (not undoable). `asked`: the welcome already asked for a name. */
export interface Settings { name: string; time: 'auto' | TimeOfDay; asked?: boolean; motion?: 'system' | 'reduce'; lastBackup?: number }
export interface Pref { key: string; value: unknown }

/** A set of record changes; null deletes. Every action is one patch, and undo applies its inverse. */
export interface Patch {
  habits?: Record<string, Habit | null>
  entries?: Record<string, Entry | null>
  timers?: Record<string, number | null>
  sleep?: Record<string, SleepRow | null>
  moods?: Record<string, MoodRow | null>
  books?: Record<string, Book | null>
  expenses?: Record<string, Expense | null>
  vision?: Record<string, VisionItem | null>
  photos?: Record<string, PhotoRow | null>
  prefs?: Record<string, Pref | null>
  plans?: Record<string, Plan | null>
  notes?: Record<string, Note | null>
  journal?: Record<string, JournalRow | null>
  goals?: Record<string, Goal | null>
  resets?: Record<string, ResetRow | null>
}
type TableName = keyof Patch

/** Tables kept in state as id -> row maps (habits are a sorted list, timers a number map). */
const ROWS = ['entries', 'sleep', 'moods', 'books', 'expenses', 'vision', 'photos', 'prefs', 'plans', 'notes', 'journal', 'goals', 'resets'] as const
const TABLES: TableName[] = ['habits', 'timers', ...ROWS]
const table = (t: TableName) => db[t] as unknown as Table<object, string>

/** onUndo: anything outside the patch to put back too (a restore also brings back the name and time of day). */
interface Step { label: string; inverse: Patch; after: Patch; merge?: string; at: number; onUndo?: () => void }

interface State {
  ready: boolean
  habits: Habit[]
  entries: Record<string, Entry>
  timers: Timers
  sleep: Record<string, SleepRow>
  moods: Record<string, MoodRow>
  books: Record<string, Book>
  expenses: Record<string, Expense>
  vision: Record<string, VisionItem>
  photos: Record<string, PhotoRow>
  prefs: Record<string, Pref>
  plans: Record<string, Plan>
  notes: Record<string, Note>
  journal: Record<string, JournalRow>
  goals: Record<string, Goal>
  resets: Record<string, ResetRow>
  settings: Settings
  undoStack: Step[]
  toast: { id: number; label: string; undoable: boolean } | null
  /** Set when a book is finished, for the shelf's celebration. */
  celebrate: { id: number; bookId: string } | null
  load: () => Promise<void>
  tap: (habitId: string, now?: number) => void
  /** Count habits only: add (or with a negative delta, remove) units today, never below 0. The Read habit also moves the current book. */
  addCount: (habitId: string, delta: number, now?: number) => void
  /** Correct today's total for a count (in its unit) or timer (in minutes) habit. Read also moves the current book. */
  setToday: (habitId: string, value: number, now?: number) => void
  setSleep: (day: string, minutes: number | null) => void
  setMood: (day: string, mood: number | null, note?: string) => void
  /**
   * Books finished breathing minutes onto the meditate habit, each to the day it ended (`ends` are timestamps).
   * Every call in one session folds into one undo step. False when there is no active meditate habit.
   */
  logBreath: (ends: number[], session: string, total: number) => boolean
  /** Log pages on a book; they also count towards the Read habit. Never past the last page. */
  logPages: (bookId: string, pages: number, now?: number) => void
  saveBook: (b: { id?: string; title: string; author: string; pages: number; status: BookStatus; page?: number }) => void
  deleteBook: (id: string) => void
  setCurrentBook: (id: string) => void
  setGoal: (year: number, books: number | null) => void
  addExpense: (e: Omit<Expense, 'id' | 'month' | 'at'>) => void
  saveExpense: (e: Omit<Expense, 'month'>) => void
  deleteExpense: (id: string) => void
  setBudget: (month: string, amount: number | null) => void
  setChips: (chips: Chip[]) => void
  setCurrency: (code: string) => void
  /** `photo`: a new photo, null to remove it, undefined to keep it. Resolves false if it couldn't be saved. */
  saveVision: (v: { id?: string; title: string; step: string; progress: number; art: string }, photo?: Omit<PhotoRow, 'id'> | null) => Promise<boolean>
  deleteVision: (id: string) => void
  moveVision: (id: string, x: number, y: number) => void
  /** Swap places (order and board position) with the previous (-1) or next (1) polaroid. */
  swapVision: (id: string, dir: -1 | 1) => void
  bumpVision: (id: string, delta: number) => void
  /** Create or update an event or task. Events need a day and times. Returns the id. */
  savePlan: (p: Partial<Plan> & { title: string; kind: Plan['kind'] }) => string | null
  /** Move or resize (same id in quick succession folds into one undo step); start null sends a task back to the tray. */
  placePlan: (id: string, day: string, start: number | null, end?: number) => void
  togglePlan: (id: string, now?: number) => void
  /** One tap: the task moves to tomorrow, keeping its time. */
  taskTomorrow: (id: string, now?: number) => void
  /** Save the To-do order of these tasks, first to last. */
  reorderTasks: (ids: string[]) => void
  deletePlan: (id: string) => void
  saveNote: (n: { id?: string; text: string; pinned?: boolean }) => void
  deleteNote: (id: string) => void
  /** Save the weekly reset in progress (answers, step, choices). Quiet: no toast for every keystroke. */
  saveReset: (week: string, patch: Partial<Omit<ResetRow, 'week'>>) => void
  /** Move (to next Monday's tray), keep or drop the week's unfinished tasks, as one undo step. */
  applyMoves: (week: string, choices: Record<string, 'move' | 'keep' | 'drop'>) => void
  /** Hide this week's Sunday prompt on Today. */
  dismissReset: (week: string) => void
  /** Create or update a goal (title, target, steps, linked polaroid). Returns the id. */
  saveGoal: (g: Partial<Goal> & { title: string }) => string | null
  deleteGoal: (id: string) => void
  toggleStep: (goalId: string, stepId: string) => void
  /** Put a step in the calendar's task tray, linked both ways. */
  stepToCalendar: (goalId: string, stepId: string) => void
  /** Autosave a journal day. Future days are refused. Resolves false if it wasn't saved (another tab wrote first). */
  saveJournal: (day: string, text: string, good: string[], now?: number) => Promise<boolean>
  /** Log a habit: check marks it done (never undone), count adds units, timer adds minutes. */
  logHabit: (id: string, amount: number, now?: number) => void
  /** Save everything a quick capture found, as one undo step. Returns how many were saved. */
  capture: (items: Capture[], now?: number) => number
  undo: () => void
  saveHabit: (h: Omit<Habit, 'id' | 'order' | 'archived'> & { id?: string }) => void
  setArchived: (id: string, archived: boolean) => void
  reorder: (ids: string[]) => void
  setSettings: (s: Partial<Settings>) => void
  /** Replace everything on this device with a checked backup, as one undo step. */
  restoreBackup: (b: Backup) => Promise<boolean>
  dismissToast: () => void
  /** Re-read rows (and the shared settings) after sync wrote them, here and in other tabs. */
  refresh: (keys: Partial<Record<TableName, string[]>>, settings?: boolean) => Promise<void>
  /** Open another database (an account's, or the device's own) and load it in place of this one; `prepare` runs before it loads. */
  switchDb: (next: HearthDB, prepare?: () => Promise<unknown>) => Promise<void>
}

/** Everything a fresh load starts from. */
const EMPTY = {
  ready: false, habits: [] as Habit[], entries: {}, timers: {}, sleep: {}, moods: {}, books: {}, expenses: {}, vision: {},
  photos: {}, prefs: {}, plans: {}, notes: {}, journal: {}, goals: {}, resets: {}, settings: { name: '', time: 'auto' } as Settings,
}

const sortHabits = (hs: Habit[]) => [...hs].sort((a, b) => a.order - b.order)
let toastId = 0
let loading: Promise<void> | undefined

/** Rows compared as stored. Photo blobs serialise to {}, which is fine: photo rows are never edited, only added or removed. */
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const keysOf = (p: Patch) => Object.fromEntries(Object.entries(p).filter(([, r]) => r).map(([t, r]) => [t, Object.keys(r!)])) as Record<TableName, string[]>
class Conflict extends Error {}
const blankReset = (week: string): ResetRow => ({ week, step: 0, well: '', wait: [], next: '', moved: {}, updated: 0 })

/**
 * Undo for a row another tab changed since: counts subtract what the step added; anything else can't
 * be undone safely (undefined). `now`, `after`, `before` are the row as held, as the step left it, and before it.
 */
const rebase = (t: TableName, now: unknown, after: unknown, before: unknown): unknown => {
  if (now == null || after == null) return undefined
  if (t === 'entries') {
    const n = now as Entry, d = (after as Entry).value - ((before as Entry | null)?.value ?? 0)
    const value = Math.max(0, n.value - d)
    return value ? { ...n, value } : null
  }
  if (t === 'books' && before != null) {
    const n = now as Book, a = after as Book, b = before as Book
    const log = { ...n.log }
    for (const day of new Set([...Object.keys(a.log), ...Object.keys(b.log)])) {
      const v = Math.max(0, (log[day] ?? 0) - ((a.log[day] ?? 0) - (b.log[day] ?? 0)))
      if (v) log[day] = v; else delete log[day]
    }
    const page = Math.min(n.pages, Math.max(0, n.page - (a.page - b.page)))
    // finishing the book was part of this step: unfinish it too
    const status = a.status !== b.status && n.status === a.status && page < n.pages ? b.status : n.status
    return { ...n, page, log, status, finishedOn: status === n.status ? n.finishedOn : b.finishedOn }
  }
  return undefined
}
const nameOf = (t: TableName, row: unknown): string => {
  const r = (row ?? {}) as Record<string, unknown>
  const named = (r.title ?? r.name ?? r.label) as string | undefined
  const kind: Record<string, string> = { sleep: 'sleep', moods: 'the mood', journal: 'the journal entry', notes: 'a note', prefs: 'a setting', timers: 'a timer', photos: 'a photo', entries: 'a habit' }
  return named ? `"${named}"` : kind[t] ?? t
}

export const CONFLICT_TEXT = 'That was changed in another tab, so nothing was overwritten. You are seeing the latest now.'
const failText = (err: unknown) => {
  const e = err as { name?: string; inner?: { name?: string } } | undefined
  if (err instanceof Conflict) return CONFLICT_TEXT
  if (e?.name === 'QuotaExceededError' || e?.inner?.name === 'QuotaExceededError') return 'Storage on this device is full, so that change was not saved. Remove some photos or free up space, then try again.'
  return "Couldn't save that change. Try again."
}

// Other tabs of the app announce what they changed; this tab re-reads those rows (of the same database only).
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hearthbloom') : null
;(channel as unknown as { unref?: () => void } | null)?.unref?.() // don't hold Node (tests) open
const announce = (keys: Partial<Record<string, string[]>>, settings = false) => channel?.postMessage({ db: db.name, keys, settings })

export const pref = <T,>(s: Pick<State, 'prefs'>, key: string, fallback: T): T => (s.prefs[key]?.value as T | undefined) ?? fallback
export const currentBookId = (s: Pick<State, 'prefs' | 'books'>) => {
  const id = pref<string | null>(s, 'currentBook', null)
  return id && s.books[id]?.status === 'reading' ? id : null
}

/** Saves still being written, so a reload can wait for them instead of cutting one off. */
const inflight = new Set<Promise<unknown>>()
const track = <T,>(p: Promise<T>) => { inflight.add(p); p.finally(() => inflight.delete(p)).catch(() => {}); return p }
export const whenSaved = () => Promise.allSettled([...inflight])

export const useStore = create<State>((set, get) => {
  /** The row this tab currently holds for t/id, in patch form. */
  const held = (t: TableName, id: string): unknown =>
    t === 'habits' ? get().habits.find((h) => h.id === id) ?? null : t === 'timers' ? get().timers[id] ?? null : (get()[t] as Record<string, unknown>)[id] ?? null

  /** Apply a patch to memory only; returns the inverse patch. */
  const mem = (p: Patch): Patch => {
    const s = get()
    const inv: Patch = {}
    const habits = new Map(s.habits.map((h) => [h.id, h]))
    const timers = { ...s.timers }
    if (p.habits) {
      inv.habits = {}
      for (const [id, h] of Object.entries(p.habits)) {
        inv.habits[id] = habits.get(id) ?? null
        h ? habits.set(id, h) : habits.delete(id)
      }
    }
    if (p.timers) {
      inv.timers = {}
      for (const [id, t] of Object.entries(p.timers)) {
        inv.timers[id] = timers[id] ?? null
        if (t != null) timers[id] = t
        else delete timers[id]
      }
    }
    const rows: Record<string, unknown> = {}
    for (const t of ROWS) {
      if (!p[t]) continue
      const cur: Record<string, unknown> = { ...s[t] }
      const back: Record<string, unknown> = {}
      for (const [id, row] of Object.entries(p[t])) {
        back[id] = cur[id] ?? null
        if (row) cur[id] = row
        else delete cur[id]
      }
      ;(inv as Record<string, unknown>)[t] = back
      rows[t] = cur
    }
    set({ habits: sortHabits([...habits.values()]), timers, ...rows })
    return inv
  }

  /** The shared name and time of day changed elsewhere: keep this device's own settings, take those two. */
  const rereadSettings = async () => {
    const v = (await db.settings.get('settings'))?.value as Partial<Settings> | undefined
    if (v) set((s) => ({ settings: { ...s.settings, name: v.name ?? s.settings.name, time: v.time ?? s.settings.time } }))
  }

  /** Re-read rows from IndexedDB into memory (after another tab changed them, or a failed write). */
  const reload = async (keys: Partial<Record<TableName, string[]>>) => {
    const ts = (Object.keys(keys) as TableName[]).filter((t) => TABLES.includes(t) && Array.isArray(keys[t]))
    if (!ts.length) return
    const got = await db.transaction('r', ts.map(table), () =>
      Promise.all(ts.map(async (t) => [t, await Promise.all(keys[t]!.filter((id) => typeof id === 'string').map(async (id) => [id, (await table(t).get(id)) ?? null] as const))] as const)))
    const p: Patch = {}
    for (const [t, rows] of got) {
      ;(p as Record<string, unknown>)[t] = Object.fromEntries(rows.map(([id, r]) => [id, t === 'timers' ? (r as { startedAt?: number } | null)?.startedAt ?? null : r]))
    }
    mem(p)
  }

  /**
   * Write a patch to IndexedDB, but only if every row it touches is still what this tab last saw (`inv`).
   * Otherwise another tab changed it first: nothing is written, and this tab reloads those rows.
   */
  const persist = (p: Patch, inv: Patch) =>
    db.transaction('rw', [...TABLES.map(table), ...(hook?.tables.map((t) => db.table(t)) ?? [])], async () => {
      for (const t of Object.keys(p) as TableName[]) {
        for (const id of Object.keys(p[t] ?? {})) {
          const stored = await table(t).get(id)
          if (!same(t === 'timers' ? (stored as { startedAt?: number } | undefined)?.startedAt : stored, inv[t]?.[id])) throw new Conflict()
        }
      }
      for (const t of Object.keys(p) as TableName[]) {
        for (const [id, row] of Object.entries(p[t] ?? {})) {
          if (row == null) await table(t).delete(id)
          else await table(t).put(t === 'timers' ? { habitId: id, startedAt: row } : (row as object))
        }
      }
      await hook?.record(p, inv)
    })

  /** Apply in memory now, save in the background; on failure, show why and restore what is stored. */
  const commit = (p: Patch, onFail: () => void, pre?: Patch) => {
    const inverse = pre ?? mem(p)
    const saved = track(persist(p, inverse)).then(
      () => { announce(keysOf(p)); return true },
      async (err) => {
        if (!(err instanceof Conflict)) console.error(err)
        await reload(keysOf(p))
        onFail()
        set({ toast: { id: ++toastId, label: failText(err), undoable: false } })
        return false
      },
    )
    return { inverse, saved }
  }

  /**
   * Apply a patch as one undo step. With `merge`, edits with the same key in quick succession
   * (dragging the sleep moon, typing a note) fold into the previous step, which keeps the oldest values.
   */
  const join = (a: Patch, b: Patch) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((t) => [t, { ...a[t as TableName], ...b[t as TableName] }])) as Patch
  /** While set, run() only applies to memory and collects; group() then saves it all as one undo step. */
  let grouping: { inverse: Patch; after: Patch } | null = null
  const run = (label: string, p: Patch, merge?: string, window = 4000, toast = true) => {
    if (grouping) {
      // the oldest value of each row is what undo restores; the newest is what gets saved
      grouping.inverse = join(mem(p), grouping.inverse)
      grouping.after = join(grouping.after, p)
      return Promise.resolve(true)
    }
    let step: Step | undefined
    const { inverse, saved } = commit(p, () => set((s) => ({ undoStack: s.undoStack.filter((x) => x !== step) })))
    const now = Date.now()
    set((s) => {
      const top = s.undoStack.at(-1)
      const fold = merge && top?.merge === merge && now - top.at < window
      step = fold
        ? { label, merge, at: now, inverse: join(inverse, top.inverse), after: join(top.after, p) }
        : { label, merge, at: now, inverse, after: p }
      return { undoStack: [...s.undoStack.slice(fold ? 0 : -49, fold ? -1 : undefined), step], ...(toast ? { toast: { id: ++toastId, label, undoable: true } } : {}) }
    })
    return saved
  }

  /** Run several actions as one undo step (a quick capture). */
  const group = (name: string | (() => string), fn: () => void) => {
    grouping = { inverse: {}, after: {} }
    let g: { inverse: Patch; after: Patch }
    try { fn() } finally { g = grouping; grouping = null }
    if (!Object.keys(g.after).length) return false
    const label = typeof name === 'string' ? name : name()
    let step: Step | undefined
    commit(g.after, () => set((s) => ({ undoStack: s.undoStack.filter((x) => x !== step) })), g.inverse)
    step = { label, at: Date.now(), inverse: g.inverse, after: g.after }
    set((s) => ({ undoStack: [...s.undoStack.slice(-49), step!], toast: { id: ++toastId, label, undoable: true } }))
    return true
  }

  const countPatch = (h: Habit, value: number, day: string): Patch => {
    const id = entryId(h.id, day)
    return { entries: { [id]: { id, habitId: h.id, day, value } } }
  }

  /** Patch that stops a running timer and books its time onto each local day it spanned. */
  /** A goal as saved, with its linked polaroid's progress and its calendar tasks' done state kept in step. */
  const goalPatch = (g: Goal): Patch => {
    const p: Patch = { goals: { [g.id]: g } }
    const v = g.visionId ? get().vision[g.visionId] : undefined
    if (v && v.progress !== goalProgress(g)) p.vision = { [v.id]: { ...v, progress: goalProgress(g) } }
    for (const s of g.steps) {
      const t = s.planId ? get().plans[s.planId] : undefined
      if (t && !!t.done !== s.done) (p.plans ??= {})[t.id] = { ...t, done: s.done }
    }
    return p
  }

  const stopTimer = (h: Habit, now: number): Patch => {
    const start = get().timers[h.id]
    if (start == null) return {}
    const entries: Record<string, Entry> = {}
    for (const [day, secs] of Object.entries(splitByDay(start, now))) {
      const id = entryId(h.id, day)
      entries[id] = { id, habitId: h.id, day, value: (get().entries[id]?.value ?? 0) + secs }
    }
    return { entries, timers: { [h.id]: null } }
  }

  // ---------- library helpers ----------
  const readHabit = () => get().habits.find((x) => x.role === 'read' && !x.archived && x.type === 'count')
  const setCurrent = (id: string | null): Patch['prefs'] => ({ currentBook: id ? { key: 'currentBook', value: id } : null })
  const nextReading = (exclude: string) =>
    Object.values(get().books).filter((b) => b.status === 'reading' && b.id !== exclude).sort((a, b) => b.addedAt - a.addedAt)[0]?.id ?? null
  /** Move a book by `delta` pages; if that finishes the current book, the next one being read becomes current. */
  const pagesPatch = (b: Book, delta: number, day: string) => {
    const { moved, book } = movePages(b, delta, day)
    const patch: Patch = moved ? { books: { [b.id]: book } } : {}
    const finished = moved > 0 && book.status === 'finished' && b.status !== 'finished'
    if (finished && currentBookId(get()) === b.id) patch.prefs = setCurrent(nextReading(b.id))
    return { moved, book, patch, finished }
  }
  /** Toast text for a finished book, counting it towards the year (it is not in state yet when this runs). */
  const finishText = (b: Book, day: string) => {
    const year = Number(day.slice(0, 4))
    const n = finishedIn(Object.values({ ...get().books, [b.id]: b }), year).length
    const goal = pref<number | null>(get(), `goal:${year}`, null)
    return `Finished ${b.title}! ${goal ? `${n} of ${goal}` : count(n, 'book')} this year`
  }
  const cheer = (bookId: string) => set({ celebrate: { id: ++toastId, bookId } })

  return {
    ...EMPTY,
    undoStack: [],
    toast: null,
    celebrate: null,

    load: () => (loading ??= (async () => {
      await syncReady
      // shortcut: starter habits until the phase 5 first-run flow lets the user pick their own.
      // Seeding runs in one transaction so a second tab or a double mount can't seed twice.
      await db.transaction('rw', db.habits, db.settings, async () => {
        // an account's own database starts from its first sign-in choice, never with starter habits
        if (db instanceof AccountDB || await db.settings.get('seeded')) return
        await db.habits.bulkPut(STARTER_HABITS.map((h, i) => ({ ...h, id: crypto.randomUUID(), order: i })))
        await db.settings.put({ key: 'seeded', value: true })
      })
      const [habits, timers, settings, ...rows] = await Promise.all([
        db.habits.toArray(), db.timers.toArray(), db.settings.toArray(), ...ROWS.map((t) => table(t).toArray()),
      ])
      const stored = Object.fromEntries(settings.map((r) => [r.key, r.value]))
      set({
        ready: true,
        habits: sortHabits(habits),
        timers: Object.fromEntries(timers.map((t) => [t.habitId, t.startedAt])),
        ...Object.fromEntries(ROWS.map((t, i) => {
          const key = table(t).schema.primKey.keyPath as string
          return [t, Object.fromEntries((rows[i] as Record<string, unknown>[]).map((r) => [r[key], r]))]
        })),
        settings: { ...get().settings, ...(stored.settings as Partial<Settings> | undefined) },
      })
      if (channel) channel.onmessage = (e: MessageEvent) => {
        const m = e.data as { db?: string; keys?: Record<string, string[]>; settings?: boolean } | null
        if (!m || typeof m !== 'object' || m.db !== db.name) return
        if (m.keys) reload(m.keys).catch(console.error)
        if (m.settings) rereadSettings().catch(console.error)
      }
    })()),

    tap: (habitId, now = Date.now()) => {
      const h = get().habits.find((x) => x.id === habitId)
      if (!h) return
      const today = dayKey(now)
      const id = entryId(h.id, today)
      const cur = get().entries[id]?.value ?? 0
      if (h.type === 'check') {
        run(cur >= 1 ? `${h.name} un-done` : `${h.name} done`, {
          entries: { [id]: cur >= 1 ? null : { id, habitId: h.id, day: today, value: 1 } },
        })
      } else if (h.type === 'count') {
        get().addCount(h.id, 1, now)
      } else if (get().timers[h.id] != null) {
        run(`${h.name} paused`, stopTimer(h, now))
      } else {
        run(`${h.name} started`, { timers: { [h.id]: now } })
      }
    },

    addCount: (habitId, delta, now = Date.now()) => {
      const h = get().habits.find((x) => x.id === habitId)
      if (!h || h.type !== 'count') return
      const day = dayKey(now)
      const cur = get().entries[entryId(h.id, day)]?.value ?? 0
      const value = Math.max(0, cur + delta)
      if (value === cur) return
      const p = countPatch(h, value, day)
      let label = `${h.name}: ${value} of ${h.target}${h.unit ? ` ${h.unit}` : ''}`
      const cid = h.role === 'read' && !h.archived ? currentBookId(get()) : null
      if (cid) {
        // The Read habit and the current book move together, as one undo step.
        const b = get().books[cid]
        const r = pagesPatch(b, value - cur, day)
        Object.assign(p, r.patch)
        if (r.finished) { label = finishText(r.book, day); cheer(b.id) }
        else if (r.moved) label += ` · ${b.title} p. ${r.book.page}`
      }
      run(label, p)
    },

    setToday: (habitId, value, now = Date.now()) => {
      const h = get().habits.find((x) => x.id === habitId)
      if (!h || !Number.isFinite(value) || value < 0) return
      const day = dayKey(now)
      const id = entryId(h.id, day)
      if (h.type === 'count') return get().addCount(h.id, Math.round(Math.min(value, 99999)) - (get().entries[id]?.value ?? 0), now)
      if (h.type !== 'timer') return
      // a running timer is stopped first, so the corrected total is what stays
      const p = stopTimer(h, now)
      const secs = Math.round(Math.min(value, 24 * 60)) * 60
      const cur = (p.entries?.[id] as Entry | undefined)?.value ?? get().entries[id]?.value ?? 0
      if (secs === cur && !p.timers) return
      run(`${h.name} today: ${Math.round(secs / 60)} min`, { ...p, entries: { ...p.entries, [id]: secs ? { id, habitId: h.id, day, value: secs } : null } })
    },

    setSleep: (day, minutes) => {
      if (minutes === (get().sleep[day]?.minutes ?? null)) return
      const label = minutes == null ? 'Cleared sleep' : `Slept ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
      run(label, { sleep: { [day]: minutes == null ? null : { day, minutes } } }, `sleep:${day}`)
    },

    setMood: (day, mood, note) => {
      const cur = get().moods[day]
      if (mood == null) return cur ? void run('Cleared mood', { moods: { [day]: null } }) : undefined
      const row = { day, mood, note: (note ?? cur?.note ?? '').slice(0, 80) }
      if (cur && cur.mood === row.mood && cur.note === row.note) return
      const noteOnly = cur?.mood === mood
      run(noteOnly ? 'Mood note saved' : 'Mood saved', { moods: { [day]: row } }, noteOnly ? `mood-note:${day}` : undefined)
    },

    logBreath: (ends, session, total) => {
      const h = get().habits.find((x) => x.role === 'meditate' && !x.archived && x.type === 'timer')
      if (!h) return false
      if (!ends.length) return true
      const entries: Record<string, Entry> = {}
      for (const t of ends) {
        const day = dayKey(t)
        const id = entryId(h.id, day)
        const cur = entries[id]?.value ?? get().entries[id]?.value ?? 0
        entries[id] = { id, habitId: h.id, day, value: cur + 60 }
      }
      // shortcut: folds only while this session is the newest undo step; anything done in between starts a new step.
      run(`Breathe: ${total} min added to ${h.name}`, { entries }, `breathe:${session}`, Infinity)
      return true
    },

    // ---------- library ----------
    logPages: (bookId, pages, now = Date.now()) => {
      const b = get().books[bookId]
      if (!b || !Number.isFinite(pages)) return
      const day = dayKey(now)
      const r = pagesPatch(b, pages, day)
      if (!r.moved) return
      const h = readHabit()
      if (h) Object.assign(r.patch, countPatch(h, Math.max(0, (get().entries[entryId(h.id, day)]?.value ?? 0) + r.moved), day))
      if (r.finished) cheer(b.id)
      run(r.finished ? finishText(r.book, day) : `${r.moved > 0 ? 'Read' : 'Took back'} ${Math.abs(r.moved)} ${Math.abs(r.moved) === 1 ? 'page' : 'pages'} of ${b.title}`, r.patch)
    },

    saveBook: (draft) => {
      const old = draft.id ? get().books[draft.id] : undefined
      const id = old?.id ?? crypto.randomUUID()
      const day = dayKey()
      const pages = Math.min(MAX_PAGES, Math.max(1, Math.round(draft.pages) || 1))
      let status = draft.status
      let page = Math.min(pages, Math.max(0, Math.round(draft.page ?? old?.page ?? 0)))
      if (status === 'finished') page = pages
      else if (page >= pages) {
        if (old?.status === 'finished') page = 0 // re-reading starts again
        else status = 'finished' // reaching the last page finishes it
      }
      const book: Book = {
        id, title: draft.title.trim().slice(0, 80) || 'Untitled', author: draft.author.trim().slice(0, 60), pages, page, status,
        addedAt: old?.addedAt ?? Date.now(), finishedOn: status === 'finished' ? (old?.finishedOn ?? day) : undefined, log: old?.log ?? {},
      }
      const p: Patch = { books: { [id]: book } }
      const cur = currentBookId(get())
      if (status === 'reading' && !cur) p.prefs = setCurrent(id)
      else if (cur === id && status !== 'reading') p.prefs = setCurrent(nextReading(id))
      const finished = status === 'finished' && old != null && old.status !== 'finished'
      if (finished) cheer(id)
      run(finished ? finishText(book, day) : old ? `Saved ${book.title}` : `Added ${book.title}`, p)
    },

    deleteBook: (id) => {
      const b = get().books[id]
      if (!b) return
      run(`Deleted ${b.title}`, { books: { [id]: null }, ...(currentBookId(get()) === id ? { prefs: setCurrent(nextReading(id)) } : {}) })
    },

    setCurrentBook: (id) => {
      const b = get().books[id]
      if (!b || currentBookId(get()) === id) return
      const book: Book = b.status === 'reading' ? b : { ...b, status: 'reading', page: b.status === 'finished' ? 0 : b.page, finishedOn: undefined }
      run(`Now reading ${b.title}`, { ...(book !== b ? { books: { [id]: book } } : {}), prefs: setCurrent(id) })
    },

    setGoal: (year, n) => {
      const key = `goal:${year}`
      const v = n == null || !(n >= 1) ? null : Math.min(500, Math.round(n))
      if (v === pref(get(), key, null)) return
      run(v ? `Goal: ${count(v, 'book')} in ${year}` : `Cleared the ${year} goal`, { prefs: { [key]: v ? { key, value: v } : null } })
    },

    // ---------- money ----------
    addExpense: (e) => {
      const amount = Math.round(e.amount)
      if (!(amount > 0 && amount <= MAX_AMOUNT)) return
      const id = crypto.randomUUID()
      const row: Expense = { id, amount, label: e.label.trim().slice(0, 40), category: e.category, day: e.day, month: monthOf(e.day), at: Date.now() }
      run(`${row.label || 'Spent'} · ${formatMoney(amount, pref(get(), 'currency', 'INR'))}`, { expenses: { [id]: row } })
    },

    saveExpense: (e) => {
      const amount = Math.round(e.amount)
      if (!get().expenses[e.id] || !(amount > 0 && amount <= MAX_AMOUNT)) return
      run(`Saved ${e.label || 'expense'}`, { expenses: { [e.id]: { ...e, amount, label: e.label.trim().slice(0, 40), month: monthOf(e.day) } } })
    },

    deleteExpense: (id) => {
      const e = get().expenses[id]
      if (e) run(`Deleted ${e.label || 'expense'}`, { expenses: { [id]: null } })
    },

    setBudget: (month, amount) => {
      const v = amount == null || !(amount > 0) ? null : Math.min(MAX_AMOUNT, Math.round(amount))
      if (v === budgetFor(month, get().prefs)) return
      const key = budgetKey(month)
      // null means "no budget from this month on"; months after it that have their own budget keep it.
      run(v == null ? 'Budget cleared' : `Budget: ${formatMoney(v, pref(get(), 'currency', 'INR'))} a month`, { prefs: { [key]: { key, value: v } } })
    },

    setChips: (chips) => {
      const clean = chips.filter((c) => c.label.trim() && c.amount > 0 && c.amount <= MAX_AMOUNT).slice(0, 8)
        .map((c) => ({ label: c.label.trim().slice(0, 20), amount: Math.round(c.amount), category: c.category }))
      if (same(clean, pref(get(), 'chips', DEFAULT_CHIPS))) return
      run('Quick-add chips saved', { prefs: { chips: { key: 'chips', value: clean } } })
    },

    setCurrency: (code) => {
      if (code === pref(get(), 'currency', 'INR')) return
      run(`Currency: ${code}`, { prefs: { currency: { key: 'currency', value: code } } })
    },

    // ---------- vision board ----------
    saveVision: (draft, photo) => {
      const old = draft.id ? get().vision[draft.id] : undefined
      const id = old?.id ?? crypto.randomUUID()
      const p: Patch = {}
      let photoId = old?.photoId
      if (photo !== undefined) {
        p.photos = {}
        if (old?.photoId) p.photos[old.photoId] = null
        photoId = photo ? crypto.randomUUID() : undefined
        if (photo && photoId) p.photos[photoId] = { id: photoId, ...photo }
      }
      const order = old?.order ?? Math.max(-1, ...Object.values(get().vision).map((v) => v.order)) + 1
      const row: VisionItem = {
        id, title: draft.title.trim().slice(0, 50) || 'A dream', step: draft.step.trim().slice(0, 80), progress: Math.max(0, Math.min(100, Math.round(draft.progress) || 0)),
        art: draft.art, photoId, order, x: old?.x, y: old?.y, tilt: old?.tilt ?? Math.round((Math.random() * 7 - 3.5) * 10) / 10,
      }
      p.vision = { [id]: row }
      return run(old ? `Saved ${row.title}` : `Pinned ${row.title}`, p)
    },

    deleteVision: (id) => {
      const v = get().vision[id]
      if (v) run(`Removed ${v.title}`, { vision: { [id]: null }, ...(v.photoId ? { photos: { [v.photoId]: null } } : {}) })
    },

    moveVision: (id, x, y) => {
      const v = get().vision[id]
      if (v && (v.x !== x || v.y !== y)) run(`Moved ${v.title}`, { vision: { [id]: { ...v, x, y } } }, `move:${id}`, 1500)
    },

    swapVision: (id, dir) => {
      const list = Object.values(get().vision).sort((a, b) => a.order - b.order)
      const i = list.findIndex((v) => v.id === id)
      const a = list[i], b = list[i + dir]
      if (!a || !b) return
      run(`Moved ${a.title} ${dir < 0 ? 'earlier' : 'later'}`, {
        vision: { [a.id]: { ...a, order: b.order, x: b.x, y: b.y }, [b.id]: { ...b, order: a.order, x: a.x, y: a.y } },
      })
    },

    bumpVision: (id, delta) => {
      const v = get().vision[id]
      if (!v) return
      const linked = Object.values(get().goals).find((g) => g.visionId === id)
      if (linked) return set({ toast: { id: ++toastId, label: `${v.title} follows the goal "${linked.title}". Tick its steps to move it.`, undoable: false } })
      const progress = Math.max(0, Math.min(100, v.progress + delta))
      if (progress !== v.progress) run(`${v.title}: ${progress}%`, { vision: { [id]: { ...v, progress } } }, `progress:${id}`)
    },

    // ---------- calendar, tasks, notes ----------
    savePlan: (draft) => {
      const old = draft.id ? get().plans[draft.id] : undefined
      const id = old?.id ?? crypto.randomUUID()
      const row: Plan = { ...old, ...draft, id, title: draft.title.trim().slice(0, 80) || (draft.kind === 'event' ? 'Event' : 'Task'), at: old?.at ?? Date.now() }
      if (row.start != null) Object.assign(row, clampTimes(row.start, row.end ?? row.start + 60))
      else { delete row.start; delete row.end }
      if (row.kind === 'event' && (row.start == null || !row.day)) return null
      if (!row.day) delete row.day
      const note = (row.note ?? '').trim().slice(0, 500)
      if (note) row.note = note; else delete row.note
      if (row.kind !== 'task' || !REPEATS.some((r) => r.v === row.repeat)) { delete row.repeat; delete row.dom }
      if (!row.done) delete row.doneAt
      run(old ? `Saved ${row.title}` : row.kind === 'event' ? `Added ${row.title}` : `Task: ${row.title}`, { plans: { [id]: row } })
      return id
    },

    placePlan: (id, day, start, end) => {
      const p = get().plans[id]
      if (!p) return
      const row: Plan = { ...p, day }
      if (start == null) {
        if (p.kind === 'event') return
        delete row.start; delete row.end
      } else Object.assign(row, clampTimes(start, end ?? start + (p.start != null && p.end != null ? p.end - p.start : 60)))
      if (same(row, p)) return
      const resized = p.start != null && row.start === p.start && row.day === p.day && row.end !== p.end
      const label = start == null ? `${p.title} back to the tray` : resized ? `Changed length of ${p.title}` : p.start == null ? `Scheduled ${p.title}` : `Moved ${p.title}`
      run(label, { plans: { [id]: row } }, `place:${id}`, 1500)
    },

    togglePlan: (id, now = Date.now()) => {
      const p = get().plans[id]
      if (!p) return
      const g = p.goalId ? get().goals[p.goalId] : undefined
      const step = g?.steps.find((s) => s.id === p.stepId)
      if (g && step) return get().toggleStep(g.id, step.id)
      const plans: Record<string, Plan | null> = {}
      const row: Plan = { ...p, done: !p.done }
      let label = p.done ? `${p.title} not done` : `Done: ${p.title}`
      if (!p.done) {
        row.doneAt = now
        // a repeating task makes just its next one, once
        // only if it never made one: if its next task was deleted, the series has ended
        if (p.repeat && !p.nextId) {
          const today = dayKey(now)
          const from = p.day ?? today
          const { done: _d, doneAt: _a, nextId: _n, order: _o, ...rest } = p
          const next: Plan = { ...rest, id: nextTaskId(p.id), day: nextRepeat(from, p.repeat, today, p.dom ?? Number(from.slice(8))), at: now, ...(p.repeat === 'monthly' ? { dom: p.dom ?? Number(from.slice(8)) } : {}) }
          row.nextId = next.id
          plans[next.id] = next
          label += `. Next: ${parseDay(next.day!).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`
        }
      } else {
        delete row.doneAt
        // unticking takes back the copy the tick made, if it's still waiting
        const n = p.nextId ? get().plans[p.nextId] : undefined
        if (n && !n.done) { plans[n.id] = null; delete row.nextId }
      }
      plans[id] = row
      run(label, { plans })
    },

    taskTomorrow: (id, now = Date.now()) => {
      const p = get().plans[id]
      const day = addDays(dayKey(now), 1)
      if (!p || p.kind !== 'task' || p.day === day) return
      run(`${p.title} moved to tomorrow`, { plans: { [id]: { ...p, day } } })
    },

    reorderTasks: (ids) => {
      const plans: Record<string, Plan> = {}
      ids.forEach((id, i) => { const p = get().plans[id]; if (p && p.order !== i) plans[id] = { ...p, order: i } })
      if (Object.keys(plans).length) run('Reordered your to-do list', { plans }, 'reorder', 1500)
    },

    deletePlan: (id) => {
      const p = get().plans[id]
      if (p) run(`Deleted ${p.title}`, { plans: { [id]: null } })
    },

    saveJournal: (day, text, good, now = Date.now()) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > dayKey(now)) return Promise.resolve(false)
      const row = { day, text: text.slice(0, 20000), good: [0, 1, 2].map((i) => (good[i] ?? '').slice(0, 200)), updated: now }
      const old = get().journal[day]
      if (old && old.text === row.text && same(old.good, row.good)) return Promise.resolve(true)
      const empty = !row.text.trim() && row.good.every((g) => !g.trim())
      // writing a page ticks the Journal habit for that day; clearing it unticks only a tick it made
      const h = get().habits.find((x) => x.role === 'journal' && !x.archived && x.type === 'check')
      const eid = h ? entryId(h.id, day) : ''
      const done = !!(h && get().entries[eid]?.value)
      const p: Patch = { journal: { [day]: empty ? null : { ...row, ticked: old?.ticked || (!done && !!h) || undefined } } }
      if (h && !empty && !done) p.entries = { [eid]: { id: eid, habitId: h.id, day, value: 1 } }
      if (h && empty && old?.ticked && done) p.entries = { [eid]: null }
      // typing folds into one undo step per day while you keep writing; no toast for every pause
      return run(p.entries ? (empty ? `Cleared the page; ${h!.name} un-done` : `${h!.name} done`) : 'Journal edited', p, `journal:${day}`, 60_000, !!p.entries)
    },

    saveGoal: (draft) => {
      const title = draft.title.trim().slice(0, 80)
      if (!title) return null
      const old = draft.id ? get().goals[draft.id] : undefined
      const id = old?.id ?? crypto.randomUUID()
      const vid = 'visionId' in draft ? draft.visionId : old?.visionId // pass visionId: undefined to unlink
      const steps = (draft.steps ?? old?.steps ?? []).map((s) => ({ ...s, text: s.text.trim().slice(0, 120) })).filter((s) => s.text).slice(0, 30)
      const g: Goal = {
        id, title, steps, at: old?.at ?? Date.now(), order: old?.order ?? Math.max(-1, ...Object.values(get().goals).map((x) => x.order)) + 1,
        ...(draft.target && /^\d{4}-\d{2}-\d{2}$/.test(draft.target) ? { target: draft.target } : {}),
        ...(vid && get().vision[vid] ? { visionId: vid } : {}),
      }
      if (old && same(old, g)) return id
      run(old ? `Saved ${title}` : `Goal added: ${title}`, goalPatch(g), old ? `goal:${id}` : undefined)
      return id
    },

    deleteGoal: (id) => {
      const g = get().goals[id]
      if (!g) return
      // calendar tasks made from its steps stay, unlinked
      const plans: Record<string, Plan> = {}
      for (const s of g.steps) { const p = s.planId ? get().plans[s.planId] : undefined; if (p) { const { goalId: _g, stepId: _s, ...rest } = p; plans[p.id] = rest } }
      run(`Deleted ${g.title}`, { goals: { [id]: null }, ...(Object.keys(plans).length ? { plans } : {}) })
    },

    toggleStep: (goalId, stepId) => {
      const g = get().goals[goalId]
      const s = g?.steps.find((x) => x.id === stepId)
      if (!g || !s) return
      const next = { ...g, steps: g.steps.map((x) => (x.id === stepId ? { ...x, done: !x.done } : x)) }
      run(s.done ? `${s.text} not done` : `Done: ${s.text} · ${g.title} ${goalProgress(next)}%`, goalPatch(next))
    },

    stepToCalendar: (goalId, stepId) => {
      const g = get().goals[goalId]
      const s = g?.steps.find((x) => x.id === stepId)
      if (!g || !s || (s.planId && get().plans[s.planId])) return
      const pid = crypto.randomUUID()
      const plan: Plan = { id: pid, kind: 'task', title: s.text, at: Date.now(), goalId, stepId, ...(s.done ? { done: true } : {}) }
      run(`${s.text} is on your to-do list`, { goals: { [goalId]: { ...g, steps: g.steps.map((x) => (x.id === stepId ? { ...x, planId: pid } : x)) } }, plans: { [pid]: plan } })
    },

    saveReset: (week, patch) => {
      const old = get().resets[week]
      const row: ResetRow = { ...(old ?? blankReset(week)), ...patch, week, updated: Date.now() }
      row.step = Math.max(0, Math.min(3, Math.round(row.step)))
      row.well = row.well.slice(0, 2000); row.next = row.next.slice(0, 2000)
      if (old && same({ ...old, updated: 0 }, { ...row, updated: 0 })) return
      const finished = patch.done && !old?.done
      run(finished ? 'Weekly reset done. See you next week.' : 'Weekly reset saved', { resets: { [week]: row } }, finished ? undefined : `reset:${week}`, 60_000, !!finished)
    },

    applyMoves: (week, choices) => {
      const next = addDays(week, 7)
      let moved = 0, dropped = 0
      group(() => [moved && `moved ${moved} to next week`, dropped && `dropped ${dropped}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()), () => {
        for (const [id, c] of Object.entries(choices)) {
          const p = get().plans[id]
          if (!p || p.kind !== 'task' || p.done) continue
          if (c === 'drop') { run('', { plans: { [id]: null } }); dropped++ }
          if (c === 'move') {
            const { start: _s, end: _e, ...rest } = p
            run('', { plans: { [id]: { ...rest, day: next } } }); moved++
          }
        }
        // what was chosen stays with the reset, so the choices can be read later
        const r = get().resets[week]
        if (moved + dropped) run('', { resets: { [week]: { ...(r ?? blankReset(week)), moved: { ...r?.moved, ...choices }, updated: Date.now() } } })
      })
    },

    dismissReset: (week) => run('Hidden until next Sunday', { prefs: { [`resetHidden:${week}`]: { key: `resetHidden:${week}`, value: true } } }),

    deleteNote: (id) => {
      const n = get().notes[id]
      if (n) run('Note deleted', { notes: { [id]: null } })
    },

    saveNote: (n) => {
      const old = n.id ? get().notes[n.id] : undefined
      const text = n.text.trim().slice(0, 4000)
      if (!text) return
      const id = old?.id ?? crypto.randomUUID()
      const now = Date.now()
      run(old ? 'Note saved' : 'Note added', { notes: { [id]: { id, text, pinned: n.pinned ?? old?.pinned ?? false, at: old?.at ?? now, updated: now } } }, old ? `note:${id}` : undefined)
    },

    logHabit: (id, amount, now = Date.now()) => {
      const h = get().habits.find((x) => x.id === id && !x.archived)
      if (!h || !(amount > 0)) return
      const day = dayKey(now)
      const eid = entryId(h.id, day)
      const cur = get().entries[eid]?.value ?? 0
      if (h.type === 'check') { if (cur < 1) run(`${h.name} done`, { entries: { [eid]: { id: eid, habitId: h.id, day, value: 1 } } }) }
      else if (h.type === 'count') get().addCount(h.id, Math.round(amount), now)
      else run(`${h.name}: +${Math.round(amount)} min`, { entries: { [eid]: { id: eid, habitId: h.id, day, value: cur + Math.round(amount) * 60 } } })
    },

    capture: (items, now = Date.now()) => {
      const s = get()
      const today = dayKey(now)
      let n = 0
      group(() => `Saved ${n} ${n === 1 ? 'thing' : 'things'} from quick capture`, () => {
        for (const it of items) {
          const before = Object.keys(grouping!.after).length + JSON.stringify(grouping!.after).length
          switch (it.kind) {
            case 'event': s.savePlan({ kind: 'event', title: it.title, day: it.day, start: it.start, end: it.end }); break
            case 'task': s.savePlan({ kind: 'task', title: it.title, ...(it.day ? { day: it.day } : {}), ...(it.start != null ? { start: it.start, end: it.end } : {}), ...(it.repeat ? { repeat: it.repeat } : {}) }); break
            case 'expense': get().addExpense({ amount: it.amount, label: it.label, category: it.category, day: it.day }); break
            case 'reading': {
              const cid = currentBookId(get())
              if (cid) get().logPages(cid, it.pages, now)
              else { const h = readHabit(); if (h) get().addCount(h.id, it.pages, now) }
              break
            }
            case 'water': { const h = get().habits.find((x) => x.role === 'water' && !x.archived); if (h) get().logHabit(h.id, it.glasses, now); break }
            case 'sleep': get().setSleep(today, it.minutes); break
            case 'mood': get().setMood(today, it.mood, it.note); break
            case 'habit': get().logHabit(it.habitId, it.amount, now); break
            case 'note': get().saveNote({ text: it.text }); break
          }
          if (Object.keys(grouping!.after).length + JSON.stringify(grouping!.after).length !== before) n++
        }
      })
      return n
    },

    undo: () => {
      const top = get().undoStack.at(-1)
      if (!top) return
      set((s) => ({ undoStack: s.undoStack.slice(0, -1) }))
      top.onUndo?.()
      // Rows nobody changed since go back as they were. Counts changed since (another tab tapped Read)
      // take back only what this step added. Anything else changed since is left alone and named.
      const p: Patch = {}
      const skipped: string[] = []
      for (const t of Object.keys(top.after) as TableName[]) {
        for (const [id, after] of Object.entries(top.after[t] ?? {})) {
          const now = held(t, id)
          const before = (top.inverse[t] as Record<string, unknown> | undefined)?.[id] ?? null
          const row = same(now, after) ? before : rebase(t, now, after, before)
          if (row === undefined) skipped.push(t === 'entries' ? `"${get().habits.find((h) => h.id === ((now ?? after) as Entry).habitId)?.name}"` : nameOf(t, now ?? after ?? before))
          else ((p as Record<string, Record<string, unknown>>)[t] ??= {})[id] = row
        }
      }
      if (!Object.keys(p).length) return set({ toast: { id: ++toastId, label: `Can't undo "${top.label}": it was changed in another tab since. Nothing was overwritten.`, undoable: false } })
      commit(p, () => {})
      const list = [...new Set(skipped)]
      set({ toast: { id: ++toastId, label: list.length ? `Undid "${top.label}", except ${list.join(', ')}, which changed in another tab since` : `Undid: ${top.label}`, undoable: false } })
    },

    saveHabit: (draft) => {
      const existing = draft.id ? get().habits.find((h) => h.id === draft.id) : undefined
      const id = existing?.id ?? crypto.randomUUID()
      const order = existing?.order ?? Math.max(-1, ...get().habits.map((h) => h.order)) + 1
      const h: Habit = { ...draft, id, order, archived: existing?.archived ?? false, role: draft.role ?? existing?.role }
      // Changing a timer habit's type would orphan its running start time, so stop it first.
      const stop = existing && existing.type === 'timer' && h.type !== 'timer' ? stopTimer(existing, Date.now()) : {}
      run(existing ? `Saved ${h.name}` : `Added ${h.name}`, { ...stop, habits: { [id]: h } })
    },

    setArchived: (id, archived) => {
      const h = get().habits.find((x) => x.id === id)
      if (!h) return
      run(archived ? `Archived ${h.name}` : `Restored ${h.name}`, {
        ...(archived ? stopTimer(h, Date.now()) : {}),
        habits: { [id]: { ...h, archived } },
      })
    },

    reorder: (ids) => {
      const byId = new Map(get().habits.map((h) => [h.id, h]))
      const habits: Record<string, Habit> = {}
      ids.forEach((id, order) => {
        const h = byId.get(id)
        if (h && h.order !== order) habits[id] = { ...h, order }
      })
      if (Object.keys(habits).length) run('Reordered habits', { habits })
    },

    setSettings: (s) => {
      const before = get().settings
      const settings = { ...before, ...s }
      set({ settings })
      const shared = settings.name !== before.name || settings.time !== before.time
      const h = shared ? hook : null
      track(db.transaction('rw', [db.settings, ...(h?.tables.map((t) => db.table(t)) ?? [])], async () => {
        await db.settings.put({ key: 'settings', value: settings })
        await h?.settings({ name: settings.name, time: settings.time }, { name: before.name, time: before.time })
      })).then(() => shared && announce({}, true)).catch(console.error)
    },

    refresh: async (keys, settings) => {
      await reload(keys)
      if (settings) await rereadSettings()
      announce(keys, settings)
    },

    switchDb: async (next, prepare) => {
      await whenSaved()
      hook = null
      useDb(next)
      loading = undefined
      set({ ...EMPTY, undoStack: [], toast: null, celebrate: null })
      await prepare?.()
      await get().load()
    },

    restoreBackup: (b) => {
      const s = get()
      const p: Patch = {}
      const add = (t: TableName, current: string[], rows: [string, unknown][]) => {
        const next: Record<string, unknown> = Object.fromEntries(current.map((id) => [id, null]))
        for (const [id, row] of rows) next[id] = row
        if (Object.keys(next).length) (p as Record<string, unknown>)[t] = next
      }
      for (const [t, key] of Object.entries(BACKUP_TABLES) as [BackupTable, string][]) {
        const rows = rowsOf(b, t)
        if (t === 'habits') add(t, s.habits.map((h) => h.id), rows.map((r) => [r.id as string, r]))
        else if (t === 'timers') add(t, Object.keys(s.timers), rows.map((r) => [r.habitId as string, r.startedAt]))
        else add(t, Object.keys(s[t]), rows.map((r) => [r[key] as string, r]))
      }
      const before = { name: s.settings.name, time: s.settings.time }
      const saved = run('Restored your backup', p)
      const step = get().undoStack.at(-1)
      if (step) step.onUndo = () => get().setSettings(before)
      get().setSettings({ ...b.settings })
      return saved
    },

    dismissToast: () => set({ toast: null }),
  }
})
