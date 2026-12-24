import { create } from 'zustand'
import type { Table } from 'dexie'
import { db } from './db'
import { dayKey, splitByDay } from './lib/day'
import { entryId, STARTER_HABITS, type Entry, type Habit, type Timers } from './lib/habits'
import type { MoodRow, SleepRow } from './lib/wellbeing'

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
export interface Settings { name: string; time: 'auto' | TimeOfDay }

/** A set of record changes; null deletes. Every action is one patch, and undo applies its inverse. */
export interface Patch {
  habits?: Record<string, Habit | null>
  entries?: Record<string, Entry | null>
  timers?: Record<string, number | null>
  sleep?: Record<string, SleepRow | null>
  moods?: Record<string, MoodRow | null>
}

/** Tables kept in state as id -> row maps (habits are a sorted list, timers a number map). */
const ROWS = ['entries', 'sleep', 'moods'] as const

interface State {
  ready: boolean
  habits: Habit[]
  entries: Record<string, Entry>
  timers: Timers
  sleep: Record<string, SleepRow>
  moods: Record<string, MoodRow>
  settings: Settings
  undoStack: { label: string; inverse: Patch; merge?: string; at: number }[]
  toast: { id: number; label: string; undoable: boolean } | null
  load: () => Promise<void>
  tap: (habitId: string, now?: number) => void
  /** Count habits only: add (or with a negative delta, remove) units today, never below 0. */
  addCount: (habitId: string, delta: number, now?: number) => void
  setSleep: (day: string, minutes: number | null) => void
  setMood: (day: string, mood: number | null, note?: string) => void
  /**
   * Books finished breathing minutes onto the meditate habit, each to the day it ended (`ends` are timestamps).
   * Every call in one session folds into one undo step. False when there is no active meditate habit.
   */
  logBreath: (ends: number[], session: string, total: number) => boolean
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

export const useStore = create<State>((set, get) => {
  /** Apply a patch to memory and IndexedDB; returns the inverse patch. */
  const apply = (p: Patch): Patch => {
    const s = get()
    const inv: Required<Patch> = { habits: {}, entries: {}, timers: {}, sleep: {}, moods: {} }
    const habits = new Map(s.habits.map((h) => [h.id, h]))
    const timers = { ...s.timers }
    for (const [id, h] of Object.entries(p.habits ?? {})) {
      inv.habits[id] = habits.get(id) ?? null
      h ? habits.set(id, h) : habits.delete(id)
    }
    for (const [id, t] of Object.entries(p.timers ?? {})) {
      inv.timers[id] = timers[id] ?? null
      if (t != null) timers[id] = t
      else delete timers[id]
    }
    const rows: Partial<Pick<State, (typeof ROWS)[number]>> = {}
    for (const t of ROWS) {
      if (!p[t]) continue
      const cur: Record<string, unknown> = { ...s[t] }
      for (const [id, row] of Object.entries(p[t])) {
        ;(inv[t] as Record<string, unknown>)[id] = cur[id] ?? null
        if (row) cur[id] = row
        else delete cur[id]
      }
      ;(rows as Record<string, unknown>)[t] = cur
    }
    set({ habits: sortHabits([...habits.values()]), timers, ...rows })

    db.transaction('rw', [db.habits, db.entries, db.timers, db.sleep, db.moods], async () => {
      for (const [id, h] of Object.entries(p.habits ?? {})) h ? await db.habits.put(h) : await db.habits.delete(id)
      for (const [id, t] of Object.entries(p.timers ?? {}))
        t != null ? await db.timers.put({ habitId: id, startedAt: t }) : await db.timers.delete(id)
      for (const t of ROWS) {
        const table = db[t] as unknown as Table<object, string>
        for (const [id, row] of Object.entries(p[t] ?? {})) row ? await table.put(row) : await table.delete(id)
      }
    }).catch((err) => {
      console.error(err)
      set({ toast: { id: ++toastId, label: "Couldn't save that change. Check storage space and try again.", undoable: false } })
    })
    return inv
  }

  /**
   * Apply a patch as one undo step. With `merge`, edits with the same key in quick succession
   * (dragging the sleep moon, typing a note) fold into the previous step, which keeps the oldest values.
   */
  const run = (label: string, p: Patch, merge?: string, window = 4000) => {
    const inverse = apply(p)
    const now = Date.now()
    set((s) => {
      const top = s.undoStack.at(-1)
      const fold = merge && top?.merge === merge && now - top.at < window
      const step = fold
        ? { label, merge, at: now, inverse: Object.fromEntries(Object.keys(inverse).map((t) => [t, { ...inverse[t as keyof Patch], ...top.inverse[t as keyof Patch] }])) as Patch }
        : { label, merge, at: now, inverse }
      return { undoStack: [...s.undoStack.slice(fold ? 0 : -49, fold ? -1 : undefined), step], toast: { id: ++toastId, label, undoable: true } }
    })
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

  return {
    ready: false,
    habits: [],
    entries: {},
    timers: {},
    sleep: {},
    moods: {},
    settings: { name: 'Rahul', time: 'auto' },
    undoStack: [],
    toast: null,

    load: () => (loading ??= (async () => {
      // shortcut: starter habits until the phase 5 first-run flow lets the user pick their own.
      // Seeding runs in one transaction so a second tab or a double mount can't seed twice.
      await db.transaction('rw', db.habits, db.settings, async () => {
        if (await db.settings.get('seeded')) return
        await db.habits.bulkPut(STARTER_HABITS.map((h, i) => ({ ...h, id: crypto.randomUUID(), order: i })))
        await db.settings.put({ key: 'seeded', value: true })
      })
      const [habits, entries, timers, settings, sleep, moods] = await Promise.all([
        db.habits.toArray(), db.entries.toArray(), db.timers.toArray(), db.settings.toArray(), db.sleep.toArray(), db.moods.toArray(),
      ])
      const stored = Object.fromEntries(settings.map((r) => [r.key, r.value]))
      set({
        ready: true,
        habits: sortHabits(habits),
        entries: Object.fromEntries(entries.map((e) => [e.id, e])),
        timers: Object.fromEntries(timers.map((t) => [t.habitId, t.startedAt])),
        sleep: Object.fromEntries(sleep.map((r) => [r.day, r])),
        moods: Object.fromEntries(moods.map((r) => [r.day, r])),
        settings: { ...get().settings, ...(stored.settings as Partial<Settings> | undefined) },
      })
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
      run(`${h.name}: ${value} of ${h.target}${h.unit ? ` ${h.unit}` : ''}`, countPatch(h, value, day))
    },

    setSleep: (day, minutes) => {
      if (minutes === (get().sleep[day]?.minutes ?? null)) return
      const label = minutes == null ? 'Cleared sleep' : `Slept ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
      run(label, { sleep: { [day]: minutes == null ? null : { day, minutes } } }, `sleep:${day}`)
    },

    setMood: (day, mood, note) => {
      const cur = get().moods[day]
      if (mood == null) return cur ? run('Cleared mood', { moods: { [day]: null } }) : undefined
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

    undo: () => {
      const top = get().undoStack.at(-1)
      if (!top) return
      apply(top.inverse)
      set((s) => ({ undoStack: s.undoStack.slice(0, -1), toast: { id: ++toastId, label: `Undid: ${top.label}`, undoable: false } }))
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
