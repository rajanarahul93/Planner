import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from './db'
import { dayKey } from './lib/day'
import { parseCapture } from './lib/capture'
import { entryId } from './lib/habits'
import { useStore } from './store'

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms))
const S = () => useStore.getState()
const today = dayKey()
const ctx = () => ({ today, habits: S().habits })
const items = (text: string) => parseCapture(text, ctx()).map((x) => x.item)
const entry = (role: string) => { const h = S().habits.find((x) => x.role === role)!; return S().entries[entryId(h.id, today)]?.value ?? 0 }

beforeAll(() => S().load())

describe('quick capture in the store', () => {
  it('saves an event, an expense, reading, water, mood and a note, and one undo reverses all of it', async () => {
    S().saveBook({ title: 'Capture Book', author: '', pages: 100, status: 'reading' })
    const book = Object.values(S().books).find((b) => b.title === 'Capture Book')!
    const before = { read: entry('read'), water: entry('water'), plans: Object.keys(S().plans).length, expenses: Object.keys(S().expenses).length, undo: S().undoStack.length }
    const n = S().capture(items('dentist tue 3pm, spent 120 on lunch, read 20 pages, 2 glasses of water, feeling good, note: buy a lamp'))
    expect(n).toBe(6)
    expect(S().undoStack.length).toBe(before.undo + 1)
    expect(S().books[book.id].page).toBe(20)
    expect(entry('read')).toBe(before.read + 20) // the book's pages also go to the Read habit
    expect(entry('water')).toBe(before.water + 2)
    expect(Object.values(S().plans).find((p) => p.title === 'Dentist')).toMatchObject({ kind: 'event', start: 900, end: 960 })
    expect(Object.values(S().expenses).some((e) => e.label === 'Lunch' && e.amount === 12000)).toBe(true)
    expect(S().moods[today]?.mood).toBe(4)
    await settle()
    expect(await db.plans.count()).toBe(before.plans + 1)

    S().undo()
    expect(S().books[book.id].page).toBe(0)
    expect([entry('read'), entry('water')]).toEqual([before.read, before.water])
    expect(Object.keys(S().plans).length).toBe(before.plans)
    expect(Object.keys(S().expenses).length).toBe(before.expenses)
    expect(S().moods[today]).toBeUndefined()
    expect(Object.values(S().notes).some((x) => x.text === 'Buy a lamp')).toBe(false)
    await settle()
    expect(await db.plans.count()).toBe(before.plans)
    expect((await db.books.get(book.id))?.page).toBe(0)
    S().deleteBook(book.id)
  })

  it('with no current book, reading only moves the Read habit', () => {
    const r = entry('read')
    expect(S().capture(items('read 7 pages'))).toBe(1)
    expect(entry('read')).toBe(r + 7)
    S().undo()
  })

  it('a habit already done counts as nothing saved', () => {
    const stretch = S().habits.find((h) => h.name === 'Stretch')!
    S().logHabit(stretch.id, 1)
    expect(S().capture(items('stretch'))).toBe(0)
    S().undo()
  })
})

describe('plans', () => {
  it('events need a time; tasks go to the tray and can be placed and sent back', () => {
    expect(S().savePlan({ kind: 'event', title: 'No time', day: today })).toBeNull()
    const id = S().savePlan({ kind: 'task', title: 'Write card' })!
    expect(S().plans[id].start).toBeUndefined()
    S().placePlan(id, today, 600)
    expect(S().plans[id]).toMatchObject({ day: today, start: 600, end: 660 })
    S().placePlan(id, today, 630) // keeps its length
    expect(S().plans[id]).toMatchObject({ start: 630, end: 690 })
    S().placePlan(id, today, null)
    expect(S().plans[id].start).toBeUndefined()
    S().deletePlan(id)
    S().undo()
    expect(S().plans[id]).toBeTruthy()
  })

  it('times are clamped: at least 15 minutes, starting within the day, past midnight allowed', () => {
    const id = S().savePlan({ kind: 'event', title: 'Late', day: today, start: 1400, end: 1405 })!
    expect(S().plans[id]).toMatchObject({ start: 1400, end: 1415 })
    S().placePlan(id, today, 1380, 1380 + 180)
    expect(S().plans[id]).toMatchObject({ start: 1380, end: 1560 })
    S().deletePlan(id)
  })
})
