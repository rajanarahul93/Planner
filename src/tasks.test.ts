import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from './db'
import { makeBackup, parseBackup } from './lib/backup'
import { parseCapture, taskFrom } from './lib/capture'
import { addDays, dayKey } from './lib/day'
import { nextRepeat, taskSections } from './lib/plans'
import { useStore } from './store'

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms))
const S = () => useStore.getState()
const today = dayKey()
const tasks = () => Object.values(S().plans).filter((p) => p.kind === 'task')
const byTitle = (t: string) => tasks().filter((p) => p.title === t)

beforeAll(() => S().load())

describe('repeats', () => {
  it('lands on the right next day, and a late tick never leaves a pile of copies', () => {
    expect(nextRepeat('2026-03-02', 'daily', '2026-03-01')).toBe('2026-03-03')
    expect(nextRepeat('2026-03-06', 'weekdays', '2026-03-06')).toBe('2026-03-09') // Friday → Monday
    expect(nextRepeat('2026-03-02', 'weekly', '2026-03-02')).toBe('2026-03-09')
    expect(nextRepeat('2026-01-31', 'monthly', '2026-01-31')).toBe('2026-02-28')
    expect(nextRepeat('2026-02-28', 'monthly', '2026-02-28', 31)).toBe('2026-03-31') // keeps the 31st
    expect(nextRepeat('2026-03-02', 'daily', '2026-03-06')).toBe('2026-03-07') // ticked 4 days late: tomorrow, not Tuesday
    expect(nextRepeat('2026-03-02', 'weekly', '2026-03-06')).toBe('2026-03-09')
  })

  it('ticking a repeating task makes only the next one; ticking again, unticking and undo never duplicate', () => {
    const id = S().savePlan({ kind: 'task', title: 'Water plants', day: today, repeat: 'daily' })!
    S().togglePlan(id)
    expect(byTitle('Water plants')).toHaveLength(2)
    const next = byTitle('Water plants').find((p) => p.id !== id)!
    expect(next).toMatchObject({ day: addDays(today, 1), repeat: 'daily' })
    expect(next.done).toBeUndefined()
    expect(S().toast?.label).toMatch(/^Done: Water plants\. Next: /)
    // untick takes the copy back; tick again makes one again
    S().togglePlan(id)
    expect(byTitle('Water plants')).toHaveLength(1)
    S().togglePlan(id)
    expect(byTitle('Water plants')).toHaveLength(2)
    // one undo reverses the tick and its copy together
    S().undo()
    expect(byTitle('Water plants')).toHaveLength(1)
    expect(S().plans[id].done).toBe(false)
    S().deletePlan(id)
  })

  it('monthly repeats keep their day of the month through short months', () => {
    const id = S().savePlan({ kind: 'task', title: 'Rent', day: '2026-01-31', repeat: 'monthly' })!
    S().togglePlan(id, new Date(2026, 0, 31, 9).getTime())
    const feb = byTitle('Rent').find((p) => !p.done)!
    expect(feb).toMatchObject({ day: '2026-02-28', dom: 31 })
    S().togglePlan(feb.id, new Date(2026, 1, 28, 9).getTime())
    expect(byTitle('Rent').find((p) => !p.done)!.day).toBe('2026-03-31')
    for (const p of byTitle('Rent')) S().deletePlan(p.id)
  })
})

describe('to-do', () => {
  it('sorts into sections, moves to tomorrow in one step, and reorders as one undo', () => {
    const a = S().savePlan({ kind: 'task', title: 'Old one', day: addDays(today, -3) })!
    const b = S().savePlan({ kind: 'task', title: 'Today A', day: today })!
    const c = S().savePlan({ kind: 'task', title: 'Today B', day: today })!
    const d = S().savePlan({ kind: 'task', title: 'Someday' })!
    const e = S().savePlan({ kind: 'task', title: 'Later', day: addDays(today, 5) })!
    let s = taskSections(S().plans, today)
    expect(s.overdue.map((p) => p.id)).toContain(a)
    expect(s.today.map((p) => p.id)).toEqual(expect.arrayContaining([b, c]))
    expect(s.none.map((p) => p.id)).toContain(d)
    expect(s.upcoming.map((p) => p.id)).toContain(e)

    S().taskTomorrow(a)
    expect(S().plans[a].day).toBe(addDays(today, 1))
    expect(S().toast?.label).toBe('Old one moved to tomorrow')

    S().reorderTasks([c, b])
    s = taskSections(S().plans, today)
    expect(s.today.map((p) => p.id).filter((x) => x === b || x === c)).toEqual([c, b])
    S().undo()
    s = taskSections(S().plans, today)
    expect(s.today.map((p) => p.id).filter((x) => x === b || x === c)).toEqual([b, c])
    for (const x of [a, b, c, d, e]) S().deletePlan(x)
  })

  it('ticking a goal step task from To-do ticks the step too', () => {
    const g = S().saveGoal({ title: 'Run 5k', steps: [{ id: 's1', text: 'Buy shoes', done: false }] })!
    S().stepToCalendar(g, 's1')
    const pid = S().goals[g].steps[0].planId!
    S().togglePlan(pid)
    expect(S().goals[g].steps[0].done).toBe(true)
    expect(S().plans[pid].done).toBe(true)
    S().deleteGoal(g); S().deletePlan(pid)
  })

  it('notes are trimmed; events never repeat', () => {
    const t = S().savePlan({ kind: 'task', title: 'Note test', note: '  bring the form  ' })!
    expect(S().plans[t].note).toBe('bring the form')
    const ev = S().savePlan({ kind: 'event', title: 'Lunch', day: today, start: 720, end: 780, repeat: 'daily' })!
    expect(S().plans[ev].repeat).toBeUndefined()
    S().deletePlan(t); S().deletePlan(ev)
  })
})

describe('typing tasks', () => {
  const ctx = { today: '2026-03-04', habits: [] }
  it('quick capture: "call bank tomorrow" is dated, "pay rent every month" repeats', () => {
    expect(parseCapture('call bank tomorrow', ctx)[0].item).toEqual({ kind: 'task', title: 'Call bank', day: '2026-03-05' })
    expect(parseCapture('pay rent every month', ctx)[0].item).toMatchObject({ kind: 'task', title: 'Pay rent', repeat: 'monthly', day: '2026-03-04' })
    expect(parseCapture('stretch every weekday at 7am', ctx)[0].item).toMatchObject({ kind: 'task', title: 'Stretch', repeat: 'weekdays', start: 420 })
    expect(parseCapture('water plants daily', ctx)[0].item).toMatchObject({ repeat: 'daily', title: 'Water plants' })
    expect(parseCapture('spent 200 on lunch', ctx)[0].item.kind).toBe('expense') // unchanged
  })
  it('the add box: plain text stays a title on the given day; times and days are read', () => {
    expect(taskFrom('buy milk', '2026-03-04', '2026-03-04')).toEqual({ title: 'Buy milk', day: '2026-03-04' })
    expect(taskFrom('spent 200 on lunch', '2026-03-04')).toEqual({ title: 'Spent 200 on lunch' })
    expect(taskFrom('dentist friday 3pm', '2026-03-04')).toMatchObject({ title: 'Dentist', day: '2026-03-06', start: 900 })
    expect(taskFrom('pay rent every month', '2026-03-04')).toMatchObject({ repeat: 'monthly' })
  })
})

describe('backups with tasks', () => {
  it('new task fields survive a backup, and an old backup without them still imports', async () => {
    const id = S().savePlan({ kind: 'task', title: 'Backed up', day: today, repeat: 'weekly', note: 'n' })!
    await settle()
    const parsed = parseBackup(JSON.stringify(await makeBackup(db)))
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.backup.tables.plans!.find((p) => p.id === id)).toMatchObject({ repeat: 'weekly', note: 'n' })

    // a file from before To-do: tasks with only the old fields
    const old = JSON.parse(JSON.stringify(parsed.backup))
    old.tables.plans = [{ id: 'old1', kind: 'task', title: 'From an old file', at: 1 }, { id: 'old2', kind: 'task', title: 'Old dated', day: today, at: 2, done: true }]
    const p2 = parseBackup(JSON.stringify(old))
    if (!p2.ok) throw new Error(p2.error)
    await S().restoreBackup(p2.backup)
    await settle()
    const s = taskSections(S().plans, today)
    expect(s.none.map((p) => p.title)).toContain('From an old file')
    expect(s.done.map((p) => p.title)).toContain('Old dated')
    S().undo()
    await settle()
    expect(S().plans[id]).toBeTruthy()
  })
})
