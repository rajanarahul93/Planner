import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeAll, describe, expect, it } from 'vitest'
import { db, HearthDB } from './db'
import { dayKey } from './lib/day'
import { entryId, type Habit } from './lib/habits'
import { breatheCredit, breathPhase, minuteEnds, sleepFromPoint, sleepWeek, snapSleep } from './lib/wellbeing'
import { useStore } from './store'

const settle = () => new Promise((r) => setTimeout(r, 30))
const S = () => useStore.getState()
const byRole = (role: Habit['role']) => S().habits.find((h) => h.role === role)!

describe('upgrading the phase 1 database', () => {
  it('keeps every row and adds the new tables', async () => {
    const v1 = new Dexie('phase1-copy')
    v1.version(1).stores({ habits: 'id, order', entries: 'id, habitId, day', timers: 'habitId', settings: 'key' })
    await v1.open()
    const habits = [
      { id: 'w', name: 'Drink water', icon: 'glass-water', color: 'sky', type: 'count', target: 8, unit: 'glasses', order: 0, archived: false },
      { id: 'm', name: 'Meditate', icon: 'flower', color: 'lilac', type: 'timer', target: 10, order: 1, archived: false },
      { id: 'm2', name: 'Meditate again', icon: 'flower', color: 'lilac', type: 'timer', target: 5, order: 2, archived: false },
      { id: 'r', name: 'Read', icon: 'book-open', color: 'peach', type: 'count', target: 20, unit: 'pages', order: 3, archived: true },
    ]
    await v1.table('habits').bulkPut(habits)
    await v1.table('entries').bulkPut([{ id: 'w|2026-12-01', habitId: 'w', day: '2026-12-01', value: 5 }, { id: 'm|2026-12-01', habitId: 'm', day: '2026-12-01', value: 300 }])
    await v1.table('timers').put({ habitId: 'm', startedAt: 123 })
    await v1.table('settings').bulkPut([{ key: 'seeded', value: true }, { key: 'settings', value: { name: 'Rahul', time: 'dusk' } }])
    v1.close()

    const v2 = new HearthDB('phase1-copy')
    await v2.open()
    expect(v2.verno).toBe(2)
    const after = await v2.habits.orderBy('order').toArray()
    expect(after.map((h) => [h.id, h.name, h.archived, h.role])).toEqual([
      ['w', 'Drink water', false, 'water'], ['m', 'Meditate', false, 'meditate'], ['m2', 'Meditate again', false, undefined], ['r', 'Read', true, undefined],
    ])
    expect(await v2.entries.count()).toBe(2)
    expect((await v2.entries.get('m|2026-12-01'))?.value).toBe(300)
    expect((await v2.timers.get('m'))?.startedAt).toBe(123)
    expect((await v2.settings.get('settings'))?.value).toEqual({ name: 'Rahul', time: 'dusk' })
    await v2.sleep.put({ day: '2026-12-01', minutes: 450 })
    await v2.moods.put({ day: '2026-12-01', mood: 4, note: '' })
    expect(await v2.sleep.count()).toBe(1)
    v2.close()
  })
})

describe('phase 2 cards in the store', () => {
  beforeAll(() => S().load())

  it('water card and water habit share one entry; minus floors at 0; past the goal still counts', async () => {
    const w = byRole('water')
    const id = entryId(w.id, dayKey())
    for (let i = 0; i < 9; i++) S().tap(w.id) // fast taps all count
    expect(S().entries[id].value).toBe(9)
    S().addCount(w.id, -1)
    expect(S().entries[id].value).toBe(8)
    S().undo()
    expect(S().entries[id].value).toBe(9)
    for (let i = 0; i < 12; i++) S().addCount(w.id, -1)
    expect(S().entries[id].value).toBe(0)
    await settle()
    expect((await db.entries.get(id))?.value).toBe(0)
  })

  it('sleep: not logged is not 0 hours, quick drags are one undo step', async () => {
    const day = dayKey()
    expect(S().sleep[day]).toBeUndefined()
    S().setSleep(day, 0)
    expect(S().sleep[day]).toEqual({ day, minutes: 0 })
    S().setSleep(day, 435)
    S().setSleep(day, 450)
    S().undo() // one step back to before the first edit: not logged
    expect(S().sleep[day]).toBeUndefined()
    S().setSleep(day, 480)
    await settle()
    expect(await db.sleep.get(day)).toEqual({ day, minutes: 480 })
    const week = sleepWeek(day, S().sleep)
    expect(week).toHaveLength(7)
    expect(week[6]).toEqual({ day, minutes: 480 })
    expect(week[5].minutes).toBeNull()
  })

  it('mood: one per day, editable, note edits fold into one undo step', () => {
    const day = dayKey()
    S().setMood(day, 2)
    S().setMood(day, 4)
    expect(S().moods[day].mood).toBe(4)
    S().setMood(day, 4, 'Sunny walk')
    S().setMood(day, 4, 'Sunny walk by the river')
    expect(S().moods[day].note).toBe('Sunny walk by the river')
    S().undo()
    expect(S().moods[day]).toEqual({ day, mood: 4, note: '' })
    S().undo()
    expect(S().moods[day].mood).toBe(2)
    S().setMood(day, 3, 'x'.repeat(200))
    expect(S().moods[day].note).toHaveLength(80)
  })

  it('breathe: each finished minute books to the day it ended, one undo step per session', () => {
    const m = byRole('meditate')
    const night = new Date(2026, 11, 24, 23, 58, 30).getTime() // a session from 23:58:30
    const ends = minuteEnds(night, night + 3.5 * 60_000, [])
    expect(ends.map((t) => dayKey(t))).toEqual(['2026-12-24', '2026-12-25', '2026-12-25'])
    const before = { a: S().entries[entryId(m.id, '2026-12-24')]?.value ?? 0, b: S().entries[entryId(m.id, '2026-12-25')]?.value ?? 0 }
    // booked minute by minute, as the card does
    ends.forEach((t, i) => S().logBreath([t], 'session-1', i + 1))
    expect(S().entries[entryId(m.id, '2026-12-24')].value).toBe(before.a + 60)
    expect(S().entries[entryId(m.id, '2026-12-25')].value).toBe(before.b + 120)
    expect(S().toast?.label).toMatch(/3 min/)
    S().undo() // the whole session, both days
    expect(S().entries[entryId(m.id, '2026-12-24')]?.value ?? 0).toBe(before.a)
    expect(S().entries[entryId(m.id, '2026-12-25')]?.value ?? 0).toBe(before.b)
  })

  it('breathe: nothing is booked when meditate is archived', () => {
    const m = byRole('meditate')
    const id = entryId(m.id, dayKey())
    const before = S().entries[id]?.value ?? 0
    S().setArchived(m.id, true)
    expect(S().logBreath([Date.now()], 'session-2', 1)).toBe(false)
    expect(S().entries[id]?.value ?? 0).toBe(before)
    S().setArchived(m.id, false)
  })

  it('editing a habit keeps its card role', () => {
    const w = byRole('water')
    S().saveHabit({ id: w.id, name: 'Water', icon: w.icon, color: w.color, type: 'count', target: 6, unit: 'cups' })
    expect(byRole('water').name).toBe('Water')
  })
})

describe('breathe and sleep rules', () => {
  const min = 60_000
  it('counts only finished minutes not already on the meditate timer', () => {
    expect(breatheCredit(0, 59_999, [])).toBe(0)
    expect(breatheCredit(0, 3.5 * min, [])).toBe(3)
    expect(breatheCredit(0, 5 * min, [[-10 * min, 99 * min]])).toBe(0) // timer ran the whole session
    expect(breatheCredit(0, 5 * min, [[2 * min, 4 * min]])).toBe(3) // timer ran for 2 of the 5
    expect(breatheCredit(0, 5 * min, [[4.5 * min, 10 * min]])).toBe(4)
  })
  it('minute ends skip the time the meditate timer ran', () => {
    expect(minuteEnds(0, 3 * min, [])).toEqual([min, 2 * min, 3 * min])
    // timer ran 1:30–2:30: the second minute finishes a minute late
    expect(minuteEnds(0, 4 * min, [[1.5 * min, 2.5 * min]])).toEqual([min, 3 * min, 4 * min])
    expect(minuteEnds(0, 4 * min, [[-min, 9 * min]])).toEqual([])
    expect(minuteEnds(0, 59_999, [])).toEqual([])
  })
  it('4 s in, 6 s out', () => {
    expect(breathPhase(0)).toMatchObject({ phase: 'in', left: 4 })
    expect(breathPhase(3_500)).toMatchObject({ phase: 'in', left: 1 })
    expect(breathPhase(4_000)).toMatchObject({ phase: 'out', left: 6 })
    expect(breathPhase(10_000)).toMatchObject({ phase: 'in', left: 4 })
  })
  it('the moon snaps to 15 minutes along a half circle', () => {
    expect(snapSleep(452)).toBe(450)
    expect(snapSleep(-20)).toBe(0)
    expect(snapSleep(900)).toBe(720)
    expect(sleepFromPoint(0, 100, 100, 100)).toBe(0) // left end
    expect(sleepFromPoint(100, 0, 100, 100)).toBe(360) // top: 6h
    expect(sleepFromPoint(200, 100, 100, 100)).toBe(720) // right end
    expect(sleepFromPoint(190, 140, 100, 100)).toBe(720) // below the line snaps to the nearer end
  })
})
