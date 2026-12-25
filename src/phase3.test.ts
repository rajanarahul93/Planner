import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from './db'
import { addDays, dayKey } from './lib/day'
import { entryId, type Habit } from './lib/habits'
import { movePages, type Book } from './lib/library'
import { addMonths, budgetFor, formatMoney, monthOf, monthSummary, parseAmount, amountText } from './lib/money'
import { checkPhoto, fitWithin } from './lib/vision'
import { CONFLICT_TEXT, currentBookId, pref, useStore } from './store'

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms))
const S = () => useStore.getState()
const read = () => S().habits.find((h) => h.role === 'read') as Habit
const readToday = () => S().entries[entryId(read().id, dayKey())]?.value ?? 0
const bookNamed = (t: string) => Object.values(S().books).find((b) => b.title === t) as Book

beforeAll(() => S().load())

describe('library: books and the Read habit move together', () => {
  it('logging pages also adds to Read; tapping Read moves the current book; one undo reverses both', async () => {
    S().saveBook({ title: 'The Lantern Field', author: 'A. Moss', pages: 300, status: 'reading' })
    const b = bookNamed('The Lantern Field')
    expect(currentBookId(S())).toBe(b.id)
    const before = readToday()
    S().logPages(b.id, 12)
    expect(bookNamed('The Lantern Field').page).toBe(12)
    expect(readToday()).toBe(before + 12)
    S().tap(read().id) // the habit's +1
    expect(bookNamed('The Lantern Field').page).toBe(13)
    expect(readToday()).toBe(before + 13)
    S().undo()
    expect(bookNamed('The Lantern Field').page).toBe(12)
    expect(readToday()).toBe(before + 12)
    S().undo()
    expect(bookNamed('The Lantern Field').page).toBe(0)
    expect(readToday()).toBe(before)
    await settle()
    expect((await db.books.get(b.id))?.page).toBe(0)
  })

  it('with no current book only the habit changes; with Read archived only the book changes', () => {
    const b = bookNamed('The Lantern Field')
    S().saveBook({ id: b.id, title: b.title, author: b.author, pages: b.pages, status: 'want' })
    expect(currentBookId(S())).toBeNull()
    const before = readToday()
    S().tap(read().id)
    expect(readToday()).toBe(before + 1)
    expect(bookNamed('The Lantern Field').page).toBe(0)

    S().setCurrentBook(b.id)
    S().setArchived(read().id, true)
    S().logPages(b.id, 5)
    expect(bookNamed('The Lantern Field').page).toBe(5)
    expect(readToday()).toBe(before + 1)
    S().setArchived(read().id, false)
  })

  it('never goes past the last page; finishing shelves it, counts towards the goal and hands over "current"', () => {
    S().saveBook({ title: 'Second Book', author: '', pages: 50, status: 'reading' })
    const lantern = bookNamed('The Lantern Field')
    S().setGoal(new Date().getFullYear(), 12)
    S().setCurrentBook(lantern.id)
    const before = readToday()
    S().logPages(lantern.id, 10_000)
    const done = bookNamed('The Lantern Field')
    expect(done.page).toBe(300)
    expect(done.status).toBe('finished')
    expect(done.finishedOn).toBe(dayKey())
    expect(readToday()).toBe(before + 295) // only the pages actually read
    expect(S().toast?.label).toMatch(/Finished The Lantern Field! \d+ of 12 this year/)
    expect(S().celebrate?.bookId).toBe(lantern.id)
    expect(currentBookId(S())).toBe(bookNamed('Second Book').id)
    S().logPages(lantern.id, 5) // a finished book can't move past the end
    expect(bookNamed('The Lantern Field').page).toBe(300)
    // Read taps with the last page in reach finish the current book exactly
    S().logPages(bookNamed('Second Book').id, 49)
    S().tap(read().id)
    expect(bookNamed('Second Book')).toMatchObject({ page: 50, status: 'finished' })
    expect(movePages({ ...done, status: 'reading', page: 298 }, 5, dayKey()).moved).toBe(2)
    expect(movePages({ ...done, page: 3 }, -10, dayKey()).moved).toBe(-3)
  })

  it('deleting a book is undoable', () => {
    const b = bookNamed('Second Book')
    S().deleteBook(b.id)
    expect(S().books[b.id]).toBeUndefined()
    S().undo()
    expect(S().books[b.id]).toEqual(b)
  })
})

describe('money', () => {
  it('stores whole paise and formats Indian numbering', () => {
    expect(parseAmount('1,25,000', 'INR')).toBe(12_500_000)
    expect(parseAmount('₹250.5', 'INR')).toBe(25_050)
    expect(parseAmount('0.1', 'INR')).toBe(10)
    expect(parseAmount('12.345', 'INR')).toBeNull()
    expect(parseAmount('-5', 'INR')).toBeNull()
    expect(parseAmount('abc', 'INR')).toBeNull()
    expect(parseAmount('0', 'INR')).toBeNull()
    expect(formatMoney(12_500_000, 'INR')).toBe('₹1,25,000')
    expect(formatMoney(25_050, 'INR')).toBe('₹250.50')
    expect(amountText(25_050, 'INR')).toBe('250.50')
    expect(Number.isInteger(parseAmount('19.99', 'INR'))).toBe(true)
    expect(parseAmount('19.99', 'INR')).toBe(1999) // no float drift (19.99 * 100 = 1998.9999…)
  })

  it('budget totals, overspending, month changes', () => {
    const today = dayKey()
    const month = monthOf(today)
    const next = addMonths(month, 1)
    S().setBudget(month, 1_000_000) // ₹10,000
    S().addExpense({ amount: 350_000, label: 'Groceries', category: 'groceries', day: today })
    S().addExpense({ amount: 120_050, label: 'Train', category: 'transport', day: today })
    let m = monthSummary(Object.values(S().expenses), month, budgetFor(month, S().prefs))
    expect(m.spent).toBe(470_050)
    expect(m.left).toBe(529_950)
    expect(m.over).toBe(false)
    expect(m.byCategory).toEqual({ groceries: 350_000, transport: 120_050 })

    S().addExpense({ amount: 600_000, label: 'Laptop repair', category: 'other', day: today })
    m = monthSummary(Object.values(S().expenses), month, budgetFor(month, S().prefs))
    expect(m.left).toBe(-70_050)
    expect(m.over).toBe(true)

    // a new month starts fresh with the same budget
    const fresh = monthSummary(Object.values(S().expenses), next, budgetFor(next, S().prefs))
    expect(fresh).toMatchObject({ spent: 0, budget: 1_000_000, left: 1_000_000, over: false })
    // changing next month's budget leaves this month alone
    S().setBudget(next, 800_000)
    expect(budgetFor(month, S().prefs)).toBe(1_000_000)
    expect(budgetFor(addMonths(next, 5), S().prefs)).toBe(800_000)
    // editing an expense's date into another month moves it
    const laptop = Object.values(S().expenses).find((e) => e.label === 'Laptop repair')!
    S().saveExpense({ ...laptop, day: `${next}-02` })
    expect(monthSummary(Object.values(S().expenses), month, 1_000_000).over).toBe(false)
    expect(monthSummary(Object.values(S().expenses), next, 800_000).spent).toBe(600_000)
    // no budget set
    expect(budgetFor('1999-01', S().prefs)).toBeNull()
    expect(monthSummary([], '1999-01', null)).toMatchObject({ left: null, over: false })
    // delete is undoable
    S().deleteExpense(laptop.id)
    expect(S().expenses[laptop.id]).toBeUndefined()
    S().undo()
    expect(S().expenses[laptop.id].month).toBe(next)
    expect(pref(S(), 'currency', 'INR')).toBe('INR')
  })
})

describe('vision photos', () => {
  it('limits size and type', () => {
    expect(fitWithin(4032, 3024)).toEqual({ w: 1600, h: 1200 })
    expect(fitWithin(1000, 3000)).toEqual({ w: 533, h: 1600 })
    expect(fitWithin(800, 600)).toEqual({ w: 800, h: 600 }) // never scaled up
    expect(checkPhoto({ type: 'image/jpeg', size: 2e6 })).toBeNull()
    expect(checkPhoto({ type: 'image/heic', size: 2e6 })).toMatch(/JPEG, PNG or WebP/)
    expect(checkPhoto({ type: 'application/pdf', size: 1e4 })).toMatch(/isn't a photo/)
    expect(checkPhoto({ type: 'image/png', size: 31 * 1024 * 1024 })).toMatch(/over 30 MB/)
  })

  it('a photo is stored in IndexedDB, and removing the polaroid (undoably) removes it', async () => {
    const blob = new Blob(['x'], { type: 'image/jpeg' })
    expect(await S().saveVision({ title: 'Kerala backwaters', step: 'Book the boat', progress: 20, art: 'sea' }, { blob, w: 10, h: 10 })).toBe(true)
    const v = Object.values(S().vision).find((x) => x.title === 'Kerala backwaters')!
    expect(await db.photos.get(v.photoId!)).toBeTruthy()
    S().deleteVision(v.id)
    await settle()
    expect(await db.photos.get(v.photoId!)).toBeUndefined()
    S().undo()
    await settle()
    expect(await db.photos.get(v.photoId!)).toBeTruthy()
    expect(S().vision[v.id].photoId).toBe(v.photoId)
  })

  it('move buttons swap order and board position, and undo puts them back', async () => {
    await S().saveVision({ title: 'Swap A', step: '', progress: 0, art: 'sea' })
    await S().saveVision({ title: 'Swap B', step: '', progress: 0, art: 'garden' })
    const by = (t: string) => Object.values(S().vision).find((x) => x.title === t)!
    S().moveVision(by('Swap A').id, 0.1, 40)
    const a = by('Swap A'), b = by('Swap B')
    S().swapVision(b.id, -1)
    expect([by('Swap B').order, by('Swap B').x, by('Swap B').y]).toEqual([a.order, 0.1, 40])
    expect(by('Swap A').order).toBe(b.order)
    S().undo()
    expect([by('Swap A').order, by('Swap B').order]).toEqual([a.order, b.order])
    await settle()
  })
})

describe('two tabs', () => {
  it("a change in another tab shows here, and is never overwritten by this tab's stale copy", async () => {
    S().saveBook({ title: 'Shared Book', author: '', pages: 200, status: 'want' })
    await settle()
    const b = bookNamed('Shared Book')
    // Another tab logs 40 pages: it writes to IndexedDB and announces it.
    await db.books.put({ ...b, page: 40 })
    const other = new BroadcastChannel('hearthbloom')
    other.postMessage({ db: 'hearthbloom', keys: { books: [b.id] } })
    await settle(80)
    expect(bookNamed('Shared Book').page).toBe(40) // shows here

    // The other tab changes it again, but this tab doesn't hear about it before acting on its old copy.
    await db.books.put({ ...b, page: 60 })
    S().logPages(b.id, 5) // computed from page 40
    await settle(80)
    expect((await db.books.get(b.id))?.page).toBe(60) // not overwritten
    expect(bookNamed('Shared Book').page).toBe(60) // and this tab now shows the latest
    expect(S().toast?.label).toBe(CONFLICT_TEXT)

    // Undo over another tab's newer pages takes back only this step's 10, keeping theirs.
    S().logPages(b.id, 10)
    await settle()
    await db.books.put({ ...bookNamed('Shared Book'), page: 100 })
    other.postMessage({ db: 'hearthbloom', keys: { books: [b.id] } })
    await settle(80)
    S().undo()
    await settle()
    expect((await db.books.get(b.id))?.page).toBe(90)
    expect(S().toast?.label).toMatch(/^Undid/)
    other.close()
  })

  it('ignores malformed messages', async () => {
    const other = new BroadcastChannel('hearthbloom')
    other.postMessage({ db: 'hearthbloom', keys: { nope: ['x'], books: 'not-a-list' } })
    other.postMessage('hello')
    await settle(60)
    expect(S().ready).toBe(true)
    other.close()
  })
})

it('day helpers used by months', () => {
  expect(addMonths('2026-12', 1)).toBe('2027-01')
  expect(addMonths('2027-01', -1)).toBe('2026-12')
  expect(monthOf(addDays('2026-12-31', 1))).toBe('2027-01')
})
