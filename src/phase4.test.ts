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
    expect(S().toast?.label).toBe('Moved Write card')
    S().placePlan(id, today, 630, 720) // dragging the bottom edge
    expect(S().plans[id]).toMatchObject({ start: 630, end: 720 })
    expect(S().toast?.label).toBe('Changed length of Write card')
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

describe('calendar layout', async () => {
  const { blocksFor, layoutDay, weekStart, clock } = await import('./lib/plans')
  const p = (id: string, day: string, start: number, end: number) => ({ id, kind: 'event' as const, title: id, day, start, end, at: 0 })
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-25')).toBe('2026-12-21') // Friday
    expect(weekStart('2026-12-21')).toBe('2026-12-21') // Monday
    expect(weekStart('2026-12-27')).toBe('2026-12-21') // Sunday belongs to the week before
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // across the new year
  })
  it('an event past midnight shows its tail on the next day', () => {
    const late = p('late', '2026-12-25', 22 * 60, 25 * 60)
    expect(blocksFor('2026-12-25', '2026-12-24', [late]).map((b) => [b.start, b.end, b.cont])).toEqual([[1320, 1440, false]])
    expect(blocksFor('2026-12-26', '2026-12-25', [late]).map((b) => [b.start, b.end, b.cont])).toEqual([[0, 60, true]])
  })
  it('overlapping events sit side by side; ones that only touch do not', () => {
    const l = layoutDay([{ start: 540, end: 600 }, { start: 570, end: 660 }, { start: 600, end: 630 }, { start: 700, end: 760 }])
    expect(l).toEqual([{ col: 0, cols: 2 }, { col: 1, cols: 2 }, { col: 0, cols: 2 }, { col: 0, cols: 1 }])
    expect(layoutDay([{ start: 0, end: 60 }, { start: 60, end: 120 }])).toEqual([{ col: 0, cols: 1 }, { col: 0, cols: 1 }])
    expect(layoutDay([{ start: 0, end: 300 }, { start: 10, end: 20 }, { start: 30, end: 40 }, { start: 35, end: 50 }]).map((x) => x.cols)).toEqual([3, 3, 3, 3])
  })
  it('clock text', () => { expect(clock(0)).toBe('12am'); expect(clock(15 * 60 + 30)).toBe('3:30pm'); expect(clock(25 * 60)).toBe('1am') })
})

describe('journal', () => {
  it('saves a day quietly, folds typing into one undo step, refuses future days, and an emptied page is removed', async () => {
    const day = dayKey()
    const before = S().undoStack.length
    expect(await S().saveJournal(day, 'Wrote a', ['tea'])).toBe(true)
    expect(await S().saveJournal(day, 'Wrote a little', ['tea', 'sun'])).toBe(true)
    expect(S().undoStack.length).toBe(before + 1)
    expect(S().journal[day]).toMatchObject({ text: 'Wrote a little', good: ['tea', 'sun', ''] })
    expect((await db.journal.get(day))?.text).toBe('Wrote a little')
    expect(await S().saveJournal('2999-01-01', 'future', [])).toBe(false)
    expect(S().journal['2999-01-01']).toBeUndefined()
    S().undo()
    expect(S().journal[day]).toBeUndefined()
    expect(await S().saveJournal(day, 'x', [])).toBe(true)
    expect(await S().saveJournal(day, '  ', ['', '', ''])).toBe(true)
    expect(S().journal[day]).toBeUndefined()
    await settle()
    expect(await db.journal.get(day)).toBeUndefined()
  })

  it('a stale tab is refused instead of overwriting the other tab', async () => {
    const day = '2026-12-01'
    await S().saveJournal(day, 'mine', [])
    await db.journal.put({ day, text: 'from the other tab', good: ['', '', ''], updated: 1 }) // another tab wrote, no broadcast yet
    expect(await S().saveJournal(day, 'mine, more', [])).toBe(false)
    expect(S().journal[day]?.text).toBe('from the other tab') // reloaded; the page merges and saves again
    expect(await S().saveJournal(day, 'mine, more\n\nfrom the other tab', [])).toBe(true)
  })
})

describe('undo after another tab changed things', () => {
  it('a capture is undone even after the other tab tapped Read: counts subtract, other rows go back, edited ones are named', async () => {
    S().saveBook({ title: 'Undo Book', author: '', pages: 300, status: 'reading' })
    const book = Object.values(S().books).find((b) => b.title === 'Undo Book')!
    const read = S().habits.find((h) => h.role === 'read')!
    const r0 = entry('read'), w0 = entry('water')
    S().capture(items('lunch with Asha fri 1pm, spent 300 on books, read 20 pages, 2 glasses of water, feeling okay, note: call the plumber'))
    await settle()
    const plan = Object.values(S().plans).find((p) => p.title === 'Lunch with Asha')!
    // the other tab taps Read (+1 to the habit and the book) and renames the event, then announces it
    const eid = entryId(read.id, today)
    await db.entries.put({ ...S().entries[eid], value: r0 + 21 })
    await db.books.put({ ...S().books[book.id], page: 21, log: { [today]: 21 } })
    await db.plans.put({ ...plan, title: 'Lunch with Asha and Ben' })
    const other = new BroadcastChannel('hearthbloom')
    other.postMessage({ db: 'hearthbloom', keys: { entries: [eid], books: [book.id], plans: [plan.id] } })
    await settle(80)
    S().undo()
    await settle()
    expect(entry('read')).toBe(r0 + 1) // their tap stays
    expect(S().books[book.id].page).toBe(1)
    expect(entry('water')).toBe(w0)
    expect(Object.values(S().expenses).some((e) => e.amount === 30000)).toBe(false)
    expect(S().moods[today]).toBeUndefined()
    expect(S().plans[plan.id]?.title).toBe('Lunch with Asha and Ben') // changed elsewhere: kept
    expect(S().toast?.label).toMatch(/except "Lunch with Asha and Ben"/)
    expect((await db.books.get(book.id))?.page).toBe(1)
    other.close()
    S().deletePlan(plan.id); S().deleteBook(book.id)
    S().addCount(read.id, -1)
  })
})

describe('correcting today', () => {
  it('a count goes down; Read moves the current book by the same pages; a timer is set in minutes; undo restores', () => {
    S().saveBook({ title: 'Fix Book', author: '', pages: 100, status: 'reading' })
    const book = Object.values(S().books).find((b) => b.title === 'Fix Book')!
    const read = S().habits.find((h) => h.role === 'read')!
    S().logPages(book.id, 30)
    const r = entry('read')
    S().setToday(read.id, r - 12)
    expect(entry('read')).toBe(r - 12)
    expect(S().books[book.id].page).toBe(18)
    S().undo()
    expect([entry('read'), S().books[book.id].page]).toEqual([r, 30])
    const med = S().habits.find((h) => h.role === 'meditate')!
    S().setToday(med.id, 25)
    expect(S().entries[entryId(med.id, today)]?.value).toBe(1500)
    S().setToday(med.id, 0)
    expect(S().entries[entryId(med.id, today)]).toBeUndefined()
    S().undo(); S().undo()
    S().deleteBook(book.id)
  })
})

describe('journal and the Journal habit', () => {
  it('writing ticks it, one undo reverses both; clearing unticks only a tick the writing made', async () => {
    const j = S().habits.find((h) => h.role === 'journal')!
    const day = '2026-12-10'
    const done = () => !!S().entries[entryId(j.id, day)]
    expect(done()).toBe(false)
    await S().saveJournal(day, 'A page', [])
    expect(done()).toBe(true)
    S().undo()
    expect([done(), S().journal[day]]).toEqual([false, undefined])
    await S().saveJournal(day, 'Again', [])
    await settle(); await S().saveJournal(day, '', ['', '', ''])
    expect(done()).toBe(false)
    // ticked by hand first: clearing the page leaves it ticked
    const d2 = '2026-12-11'
    S().tap(j.id, new Date(2026, 11, 11, 9).getTime())
    await S().saveJournal(d2, 'Hand ticked', [])
    await S().saveJournal(d2, '', [])
    expect(!!S().entries[entryId(j.id, d2)]).toBe(true)
  })
})

describe('goals', () => {
  it('progress comes from steps; a step in the calendar finishes both ways; a linked polaroid follows; undo restores all', async () => {
    S().saveVision({ title: 'Run a 10K', step: 'Three runs', progress: 10, art: 'mountain' })
    await settle()
    const v = Object.values(S().vision).find((x) => x.title === 'Run a 10K')!
    const id = S().saveGoal({ title: 'Run a 10K', target: '2027-03-01', visionId: v.id, steps: [
      { id: 's1', text: 'Buy shoes', done: false }, { id: 's2', text: 'Run 3K', done: false }, { id: 's3', text: 'Run 5K', done: false }, { id: 's4', text: '  ', done: false },
    ] })!
    expect(S().goals[id].steps).toHaveLength(3) // blank step dropped
    expect(S().vision[v.id].progress).toBe(0) // linking shares the goal's progress
    S().toggleStep(id, 's1')
    expect(S().vision[v.id].progress).toBe(33)
    S().stepToCalendar(id, 's2')
    const pid = S().goals[id].steps[1].planId!
    expect(S().plans[pid]).toMatchObject({ kind: 'task', title: 'Run 3K', goalId: id })
    S().togglePlan(pid) // finishing the task finishes the step
    expect(S().goals[id].steps[1].done).toBe(true)
    expect(S().vision[v.id].progress).toBe(67)
    S().toggleStep(id, 's2') // and the other way
    expect(S().plans[pid].done).toBe(false)
    S().bumpVision(v.id, 10) // a linked polaroid moves only with its goal
    expect(S().vision[v.id].progress).toBe(33)
    S().undo(); S().undo()
    expect(S().vision[v.id].progress).toBe(33)
    expect(S().goals[id].steps[1].done).toBe(false)
    S().deleteGoal(id)
    expect(S().plans[pid].goalId).toBeUndefined() // its task stays, unlinked
    S().undo()
    expect(S().goals[id]).toBeTruthy()
  })
})

describe('notes', () => {
  it('add, pin, edit, delete, undo', () => {
    S().saveNote({ text: 'Buy a lamp' })
    const n = Object.values(S().notes).find((x) => x.text === 'Buy a lamp')!
    S().saveNote({ id: n.id, text: n.text, pinned: true })
    expect(S().notes[n.id].pinned).toBe(true)
    S().saveNote({ id: n.id, text: 'Buy a reading lamp' })
    expect(S().notes[n.id]).toMatchObject({ text: 'Buy a reading lamp', pinned: true })
    S().deleteNote(n.id)
    expect(S().notes[n.id]).toBeUndefined()
    S().undo()
    expect(S().notes[n.id].text).toBe('Buy a reading lamp')
  })
})

describe('week summary', async () => {
  const { weekSummary, littleData } = await import('./lib/review')
  it('uses only the week, counts habit days, averages mood and sleep, lists open tasks', () => {
    const h = { id: 'h', name: 'Walk', icon: 'leaf', color: 'sage', type: 'check' as const, target: 1, order: 0, archived: false }
    const e = (day: string) => ({ [`h|${day}`]: { id: `h|${day}`, habitId: 'h', day, value: 1 } })
    const d = {
      habits: [h], timers: {}, entries: { ...e('2026-12-21'), ...e('2026-12-23'), ...e('2026-12-20') },
      moods: { '2026-12-21': { day: '2026-12-21', mood: 4, note: '' }, '2026-12-22': { day: '2026-12-22', mood: 2, note: '' } },
      sleep: { '2026-12-22': { day: '2026-12-22', minutes: 420 } },
      books: { b: { id: 'b', title: 'B', author: '', pages: 100, page: 30, status: 'reading' as const, addedAt: 0, log: { '2026-12-21': 10, '2026-12-27': 5, '2026-12-28': 9 } } },
      expenses: { x: { id: 'x', amount: 5000, label: '', category: 'food', day: '2026-12-26', month: '2026-12', at: 0 } },
      plans: {
        a: { id: 'a', kind: 'task' as const, title: 'Done', day: '2026-12-22', done: true, at: 0 },
        b: { id: 'b', kind: 'task' as const, title: 'Late', day: '2026-12-18', at: 1 },
        c: { id: 'c', kind: 'task' as const, title: 'Tray', at: 2 },
        n: { id: 'n', kind: 'task' as const, title: 'Next week', day: '2026-12-29', at: 3 },
      },
      journal: {},
    }
    const s = weekSummary(d, '2026-12-21', '2026-12-27')
    expect([s.days, s.habitDays, s.habitsDone, s.bestDay, s.mood, s.sleep, s.pages, s.spent]).toEqual([7, 2, 2, '2026-12-21', 3, 420, 15, 5000])
    expect(s.finished.map((p) => p.id)).toEqual(['a'])
    expect(s.open.map((p) => p.id)).toEqual(['b', 'c'])
    expect(weekSummary(d, '2026-12-21', '2026-12-22').days).toBe(2) // mid-week: only days lived so far
    expect(littleData(weekSummary({ ...d, entries: {}, moods: {}, sleep: {}, books: {}, expenses: {}, plans: {} }, '2026-12-21', '2026-12-27'))).toBe(true)
  })
})

describe('weekly reset in the store', () => {
  it('saves where you are; moving, keeping and dropping tasks is one undo step', () => {
    const week = '2026-12-21'
    S().saveReset(week, { step: 1, well: 'Walked most days' })
    expect(S().resets[week]).toMatchObject({ step: 1, well: 'Walked most days' })
    const a = S().savePlan({ kind: 'task', title: 'Late card', day: '2026-12-22' })!
    const b = S().savePlan({ kind: 'task', title: 'Fix shelf', day: '2026-12-23', start: 600, end: 660 })!
    const c = S().savePlan({ kind: 'task', title: 'Old idea' })!
    S().applyMoves(week, { [a]: 'keep', [b]: 'move', [c]: 'drop' })
    expect(S().plans[a].day).toBe('2026-12-22')
    expect(S().plans[b]).toMatchObject({ day: '2026-12-28' })
    expect(S().plans[b].start).toBeUndefined() // back in the tray for next Monday
    expect(S().plans[c]).toBeUndefined()
    expect(S().toast?.label).toBe('Moved 1 to next week, dropped 1')
    expect(S().resets[week].moved[b]).toBe('move')
    S().undo()
    expect(S().plans[b]).toMatchObject({ day: '2026-12-23', start: 600 })
    expect(S().plans[c]).toBeTruthy()
    S().saveReset(week, { step: 3, done: 123 })
    expect(S().resets[week].done).toBe(123)
  })
})
