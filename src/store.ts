import { create } from 'zustand'
import type { Table } from 'dexie'
import { db } from './db'
import { dayKey, splitByDay } from './lib/day'
import { entryId, STARTER_HABITS, type Entry, type Habit, type Timers } from './lib/habits'
import { finishedIn, MAX_PAGES, movePages, type Book, type BookStatus } from './lib/library'
import { budgetFor, budgetKey, DEFAULT_CHIPS, formatMoney, MAX_AMOUNT, monthOf, type Chip, type Expense } from './lib/money'
import type { PhotoRow, VisionItem } from './lib/vision'
import type { MoodRow, SleepRow } from './lib/wellbeing'

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
export interface Settings { name: string; time: 'auto' | TimeOfDay }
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
}
type TableName = keyof Patch

/** Tables kept in state as id -> row maps (habits are a sorted list, timers a number map). */
const ROWS = ['entries', 'sleep', 'moods', 'books', 'expenses', 'vision', 'photos', 'prefs'] as const
const TABLES: TableName[] = ['habits', 'timers', ...ROWS]
const table = (t: TableName) => db[t] as unknown as Table<object, string>

interface Step { label: string; inverse: Patch; after: Patch; merge?: string; at: number }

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
  settings: Settings
  undoStack: Step[]
  toast: { id: number; label: string; undoable: boolean } | null
  /** Set when a book is finished, for the shelf's celebration. */
  celebrate: { id: number; bookId: string } | null
  load: () => Promise<void>
  tap: (habitId: string, now?: number) => void
  /** Count habits only: add (or with a negative delta, remove) units today, never below 0. The Read habit also moves the current book. */
  addCount: (habitId: string, delta: number, now?: number) => void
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
  undo: () => void
  saveHabit: (h: Omit<Habit, 'id' | 'order' | 'archived'> & { id?: string }) => void
  setArchived: (id: string, archived: boolean) => void
  reorder: (ids: string[]) => void
  setSettings: (s: Partial<Settings>) => void
  dismissToast: () => void
}

const sortHabits = (hs: Habit[]) => [...hs].sort((a, b) => a.order - b.order)
let toastId = 0
let loading: Promise<void> | undefined

/** Rows compared as stored. Photo blobs serialise to {}, which is fine: photo rows are never edited, only added or removed. */
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const keysOf = (p: Patch) => Object.fromEntries(Object.entries(p).filter(([, r]) => r).map(([t, r]) => [t, Object.keys(r!)])) as Record<TableName, string[]>
class Conflict extends Error {}

export const CONFLICT_TEXT = 'That was changed in another tab, so nothing was overwritten. You are seeing the latest now.'
const failText = (err: unknown) => {
  const e = err as { name?: string; inner?: { name?: string } } | undefined
  if (err instanceof Conflict) return CONFLICT_TEXT
  if (e?.name === 'QuotaExceededError' || e?.inner?.name === 'QuotaExceededError') return 'Storage on this device is full, so that change was not saved. Remove some photos or free up space, then try again.'
  return "Couldn't save that change. Try again."
}

// Other tabs of the app announce what they changed; this tab re-reads those rows.
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hearthbloom') : null
;(channel as unknown as { unref?: () => void } | null)?.unref?.() // don't hold Node (tests) open

export const pref = <T,>(s: Pick<State, 'prefs'>, key: string, fallback: T): T => (s.prefs[key]?.value as T | undefined) ?? fallback
export const currentBookId = (s: Pick<State, 'prefs' | 'books'>) => {
  const id = pref<string | null>(s, 'currentBook', null)
  return id && s.books[id]?.status === 'reading' ? id : null
}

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
    db.transaction('rw', TABLES.map(table), async () => {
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
    })

  /** Apply in memory now, save in the background; on failure, show why and restore what is stored. */
  const commit = (p: Patch, onFail: () => void) => {
    const inverse = mem(p)
    const saved = persist(p, inverse).then(
      () => { channel?.postMessage(keysOf(p)); return true },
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
  const run = (label: string, p: Patch, merge?: string, window = 4000) => {
    let step: Step | undefined
    const { inverse, saved } = commit(p, () => set((s) => ({ undoStack: s.undoStack.filter((x) => x !== step) })))
    const now = Date.now()
    set((s) => {
      const top = s.undoStack.at(-1)
      const fold = merge && top?.merge === merge && now - top.at < window
      const join = (a: Patch, b: Patch) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((t) => [t, { ...a[t as TableName], ...b[t as TableName] }])) as Patch
      step = fold
        ? { label, merge, at: now, inverse: join(inverse, top.inverse), after: join(top.after, p) }
        : { label, merge, at: now, inverse, after: p }
      return { undoStack: [...s.undoStack.slice(fold ? 0 : -49, fold ? -1 : undefined), step], toast: { id: ++toastId, label, undoable: true } }
    })
    return saved
  }

  const countPatch = (h: Habit, value: number, day: string): Patch => {
    const id = entryId(h.id, day)
    return { entries: { [id]: { id, habitId: h.id, day, value } } }
  }

  /** Patch that stops a running timer and books its time onto each local day it spanned. */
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
    return `Finished ${b.title}! ${goal ? `${n} of ${goal}` : n === 1 ? '1 book' : `${n} books`} this year`
  }
  const cheer = (bookId: string) => set({ celebrate: { id: ++toastId, bookId } })

  return {
    ready: false,
    habits: [],
    entries: {},
    timers: {},
    sleep: {},
    moods: {},
    books: {},
    expenses: {},
    vision: {},
    photos: {},
    prefs: {},
    settings: { name: 'Rahul', time: 'auto' },
    undoStack: [],
    toast: null,
    celebrate: null,

    load: () => (loading ??= (async () => {
      // shortcut: starter habits until the phase 5 first-run flow lets the user pick their own.
      // Seeding runs in one transaction so a second tab or a double mount can't seed twice.
      await db.transaction('rw', db.habits, db.settings, async () => {
        if (await db.settings.get('seeded')) return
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
      if (channel) channel.onmessage = (e: MessageEvent) => { if (e.data && typeof e.data === 'object') reload(e.data).catch(console.error) }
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
      run(v ? `Goal: ${v} books in ${year}` : `Cleared the ${year} goal`, { prefs: { [key]: v ? { key, value: v } : null } })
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
      const progress = Math.max(0, Math.min(100, v.progress + delta))
      if (progress !== v.progress) run(`${v.title}: ${progress}%`, { vision: { [id]: { ...v, progress } } }, `progress:${id}`)
    },

    undo: () => {
      const top = get().undoStack.at(-1)
      if (!top) return
      set((s) => ({ undoStack: s.undoStack.slice(0, -1) }))
      // Only undo if nothing has changed these rows since (another tab may have): never overwrite newer work.
      const untouched = (Object.keys(top.after) as TableName[]).every((t) => Object.entries(top.after[t] ?? {}).every(([id, row]) => same(held(t, id), row)))
      if (!untouched) return set({ toast: { id: ++toastId, label: `Can't undo "${top.label}": it was changed in another tab since. Nothing was overwritten.`, undoable: false } })
      commit(top.inverse, () => {})
      set({ toast: { id: ++toastId, label: `Undid: ${top.label}`, undoable: false } })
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
      const settings = { ...get().settings, ...s }
      set({ settings })
      db.settings.put({ key: 'settings', value: settings }).catch(console.error)
    },

    dismissToast: () => set({ toast: null }),
  }
})
