import { create } from 'zustand'
import { db } from './db'
import { dayKey, splitByDay } from './lib/day'
import { entryId, STARTER_HABITS, type Entry, type Habit, type Timers } from './lib/habits'

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
export interface Settings { name: string; time: 'auto' | TimeOfDay }

/** A set of record changes; null deletes. Every action is one patch, and undo applies its inverse. */
export interface Patch {
  habits?: Record<string, Habit | null>
  entries?: Record<string, Entry | null>
  timers?: Record<string, number | null>
}

interface State {
  ready: boolean
  habits: Habit[]
  entries: Record<string, Entry>
  timers: Timers
  settings: Settings
  undoStack: { label: string; inverse: Patch }[]
  toast: { id: number; label: string; undoable: boolean } | null
  load: () => Promise<void>
  tap: (habitId: string, now?: number) => void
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
    const inv: Required<Patch> = { habits: {}, entries: {}, timers: {} }
    const habits = new Map(s.habits.map((h) => [h.id, h]))
    const entries = { ...s.entries }
    const timers = { ...s.timers }
    for (const [id, h] of Object.entries(p.habits ?? {})) {
      inv.habits[id] = habits.get(id) ?? null
      h ? habits.set(id, h) : habits.delete(id)
    }
    for (const [id, e] of Object.entries(p.entries ?? {})) {
      inv.entries[id] = entries[id] ?? null
      if (e) entries[id] = e
      else delete entries[id]
    }
    for (const [id, t] of Object.entries(p.timers ?? {})) {
      inv.timers[id] = timers[id] ?? null
      if (t != null) timers[id] = t
      else delete timers[id]
    }
    set({ habits: sortHabits([...habits.values()]), entries, timers })

    db.transaction('rw', db.habits, db.entries, db.timers, async () => {
      for (const [id, h] of Object.entries(p.habits ?? {})) h ? await db.habits.put(h) : await db.habits.delete(id)
      for (const [id, e] of Object.entries(p.entries ?? {})) e ? await db.entries.put(e) : await db.entries.delete(id)
      for (const [id, t] of Object.entries(p.timers ?? {}))
        t != null ? await db.timers.put({ habitId: id, startedAt: t }) : await db.timers.delete(id)
    }).catch((err) => {
      console.error(err)
      set({ toast: { id: ++toastId, label: "Couldn't save that change. Check storage space and try again.", undoable: false } })
    })
    return inv
  }

  const run = (label: string, p: Patch) => {
    const inverse = apply(p)
    set((s) => ({ undoStack: [...s.undoStack.slice(-49), { label, inverse }], toast: { id: ++toastId, label, undoable: true } }))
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
      const [habits, entries, timers, settings] = await Promise.all([
        db.habits.toArray(), db.entries.toArray(), db.timers.toArray(), db.settings.toArray(),
      ])
      const stored = Object.fromEntries(settings.map((r) => [r.key, r.value]))
      set({
        ready: true,
        habits: sortHabits(habits),
        entries: Object.fromEntries(entries.map((e) => [e.id, e])),
        timers: Object.fromEntries(timers.map((t) => [t.habitId, t.startedAt])),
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
        run(`${h.name}: ${cur + 1} of ${h.target}${h.unit ? ` ${h.unit}` : ''}`, {
          entries: { [id]: { id, habitId: h.id, day: today, value: cur + 1 } },
        })
      } else if (get().timers[h.id] != null) {
        run(`${h.name} paused`, stopTimer(h, now))
      } else {
        run(`${h.name} started`, { timers: { [h.id]: now } })
      }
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
      const h: Habit = { ...draft, id, order, archived: existing?.archived ?? false }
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
