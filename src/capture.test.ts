import { describe, expect, it } from 'vitest'
import { amountOf, categoryFor, parseCapture, parseOne, splitCapture, takeDay, takeTime, type CaptureContext } from './lib/capture'

// Friday 25 December 2026
const ctx: CaptureContext = {
  today: '2026-12-25',
  habits: [
    { id: 'w', name: 'Drink water', type: 'count', role: 'water', archived: false },
    { id: 'r', name: 'Read', type: 'count', role: 'read', archived: false },
    { id: 'm', name: 'Meditate', type: 'timer', role: 'meditate', archived: false },
    { id: 's', name: 'Stretch', type: 'check', archived: false },
    { id: 'j', name: 'Journal', type: 'check', archived: false },
    { id: 'p', name: 'Push-ups', type: 'count', archived: false },
    { id: 'old', name: 'Yoga', type: 'check', archived: true },
  ],
}
const one = (s: string) => parseOne(s, ctx)
const kinds = (s: string) => parseCapture(s, ctx).map((x) => x.item.kind)
const t = (h: number, m = 0) => h * 60 + m

describe('the example from the brief', () => {
  it('dentist tue 3pm, spent 120 on lunch, read 20 pages', () => {
    const r = parseCapture('dentist tue 3pm, spent 120 on lunch, read 20 pages', ctx).map((x) => x.item)
    expect(r).toEqual([
      { kind: 'event', title: 'Dentist', day: '2026-12-29', start: t(15), end: t(16) },
      { kind: 'expense', amount: 12000, label: 'Lunch', category: 'food', day: '2026-12-25' },
      { kind: 'reading', pages: 20 },
    ])
  })
})

describe('splitting', () => {
  it('splits on commas, semicolons and new lines', () => expect(splitCapture('a, b; c\nd')).toEqual(['a', 'b', 'c', 'd']))
  it('keeps Indian grouping commas inside a number', () => expect(splitCapture('spent 1,25,000 on rent, call mom')).toEqual(['spent 1,25,000 on rent', 'call mom']))
  it('splits on "and" only before something it recognises', () => {
    expect(splitCapture('dinner with anu and ravi')).toEqual(['dinner with anu and ravi'])
    expect(splitCapture('read 10 pages and spent 50 on chai')).toEqual(['read 10 pages', 'spent 50 on chai'])
  })
  it('ignores empty pieces and extra spaces', () => expect(splitCapture('  ,, call mom ,  ;  ')).toEqual(['call mom']))
  it('caps the number of pieces', () => expect(splitCapture(Array(40).fill('x').join(',')).length).toBe(20))
})

describe('days', () => {
  const day = (s: string, past = false) => takeDay(s, ctx.today, past).value
  it('today, tonight, tomorrow, yesterday', () => {
    expect(day('today')).toBe('2026-12-25'); expect(day('tonight')).toBe('2026-12-25')
    expect(day('tomorrow')).toBe('2026-12-26'); expect(day('tmrw')).toBe('2026-12-26')
    expect(day('yesterday')).toBe('2026-12-24'); expect(day('day after tomorrow')).toBe('2026-12-27')
  })
  it('weekdays look ahead; today counts, "next" skips it', () => {
    expect(day('mon')).toBe('2026-12-28'); expect(day('Tuesday')).toBe('2026-12-29')
    expect(day('fri')).toBe('2026-12-25'); expect(day('next friday')).toBe('2027-01-01')
    expect(day('thurs')).toBe('2026-12-31')
  })
  it('weekdays look back for spending and logs', () => {
    expect(day('mon', true)).toBe('2026-12-21'); expect(day('last friday')).toBe('2026-12-18')
  })
  it('5 Jan, Jan 5, 5th of January roll into next year', () => {
    expect(day('5 Jan')).toBe('2027-01-05'); expect(day('jan 5')).toBe('2027-01-05'); expect(day('5th of January')).toBe('2027-01-05')
    expect(day('31 dec')).toBe('2026-12-31'); expect(day('3 march 2028')).toBe('2028-03-03')
  })
  it('numeric dates are day first', () => {
    expect(day('5/1')).toBe('2027-01-05'); expect(day('12/3')).toBe('2027-03-12'); expect(day('1/2/27')).toBe('2027-02-01')
  })
  it('past dates without a year, looking back, stay in this year', () => expect(day('20 dec', true)).toBe('2026-12-20'))
  it('leap days: 29 Feb finds the next leap year; 29/2/2027 is refused', () => {
    expect(day('29 feb')).toBe('2028-02-29')
    expect(takeDay('29/2/2027', ctx.today).bad).toMatch(/date/)
    expect(takeDay('31 apr', ctx.today).bad).toMatch(/no 31 apr/i)
  })
  it('does not see days inside words', () => {
    expect(day('money')).toBeUndefined(); expect(day('wedding cake')).toBeUndefined(); expect(day('sunny walk')).toBeUndefined()
  })
})

describe('times', () => {
  const time = (s: string) => takeTime(s).value
  it('3pm, 3 pm, 3:30pm, 9.15 am', () => {
    expect(time('3pm')).toEqual({ start: t(15), end: t(16) }); expect(time('at 3 pm')).toEqual({ start: t(15), end: t(16) })
    expect(time('3:30pm')?.start).toBe(t(15, 30)); expect(time('9.15 am')?.start).toBe(t(9, 15))
  })
  it('12am and 12pm', () => { expect(time('12am')?.start).toBe(0); expect(time('12pm')?.start).toBe(t(12)) })
  it('24-hour: 15:00 and 09:00', () => { expect(time('15:00')?.start).toBe(t(15)); expect(time('09:00')?.start).toBe(t(9)) })
  it('noon and midnight', () => { expect(time('noon')?.start).toBe(t(12)); expect(time('midnight')?.start).toBe(0) })
  it('ranges: 3-5pm, 11-1pm, 14:00-15:30', () => {
    expect(time('3-5pm')).toEqual({ start: t(15), end: t(17) })
    expect(time('11-1pm')).toEqual({ start: t(11), end: t(13) })
    expect(time('14:00-15:30')).toEqual({ start: t(14), end: t(15, 30) })
  })
  it('a range past midnight ends the next day', () => expect(time('party 10pm-1am')).toEqual({ start: t(22), end: t(25) }))
  it('a length: for 2 hours, for half an hour', () => {
    expect(time('3pm for 2 hours')).toEqual({ start: t(15), end: t(17) })
    expect(time('7am for half an hour')).toEqual({ start: t(7), end: t(7, 30) })
  })
  it('an hour without am or pm is unclear, not guessed', () => {
    expect(takeTime('meet at 3').bad).toMatch(/am or pm/)
    expect(takeTime('call 9:30').bad).toMatch(/am or pm/)
  })
  it('impossible times are refused', () => expect(takeTime('13pm').bad).toMatch(/time/))
})

describe('amounts', () => {
  it('rupees with ₹, rs, k and Indian grouping, in paise', () => {
    expect(one('₹120 chai')).toMatchObject({ kind: 'expense', amount: 12000, label: 'Chai' })
    expect(one('rs 250 auto')).toMatchObject({ kind: 'expense', amount: 25000, category: 'transport' })
    expect(one('rs.99 snacks')).toMatchObject({ amount: 9900 })
    expect(one('paid 1.5k for groceries')).toMatchObject({ amount: 150000, label: 'Groceries', category: 'groceries' })
    expect(one('spent ₹1,25,000 on rent')).toMatchObject({ amount: 12500000, category: 'home' })
    expect(one('dinner 450 rs')).toMatchObject({ amount: 45000, label: 'Dinner' })
  })
  it('paise and lakhs without floating point', () => {
    expect(amountOf('120.50', undefined)).toBe(12050)
    expect(amountOf('0.1', 'k')).toBe(10000)
    expect(amountOf('2', 'lakh')).toBe(20000000)
  })
  it('an expense can be dated', () => expect(one('spent 80 on coffee yesterday')).toMatchObject({ kind: 'expense', day: '2026-12-24', label: 'Coffee' }))
  it('a bare number is not money without a spending word', () => expect(one('room 204')).toMatchObject({ kind: 'task' }))
  it('categories from the label', () => {
    expect(categoryFor('Uber to office')).toBe('transport'); expect(categoryFor('Pharmacy')).toBe('health'); expect(categoryFor('Stuff')).toBe('other')
  })
})

describe('the rest of the day', () => {
  it('water', () => {
    expect(one('2 glasses of water')).toEqual({ kind: 'water', glasses: 2 })
    expect(one('drank a glass of water')).toEqual({ kind: 'water', glasses: 1 })
    expect(one('water x3')).toEqual({ kind: 'water', glasses: 3 })
    expect(one('500ml water')).toEqual({ kind: 'water', glasses: 2 })
  })
  it('sleep, snapped to 15 minutes', () => {
    expect(one('slept 7h')).toEqual({ kind: 'sleep', minutes: 420 })
    expect(one('slept 7.5 hours')).toEqual({ kind: 'sleep', minutes: 450 })
    expect(one('Slept 6h 40m')).toEqual({ kind: 'sleep', minutes: 405 })
    expect(one('8 hours of sleep')).toEqual({ kind: 'sleep', minutes: 480 })
    expect(one('slept 15 hours')).toMatchObject({ kind: 'task', why: /12 hours/ })
  })
  it('mood, with what follows as the note', () => {
    expect(one('feeling great after the walk')).toEqual({ kind: 'mood', mood: 5, note: 'After the walk' })
    expect(one("I'm feeling a bit low")).toEqual({ kind: 'mood', mood: 2, note: '' })
    expect(one('mood: 3')).toEqual({ kind: 'mood', mood: 3, note: '' })
  })
  it('an unknown mood word becomes a task with a reason', () => expect(one('feeling purple')).toMatchObject({ kind: 'task', why: /purple/ }))
  it('reading', () => {
    expect(one('read 20 pages')).toEqual({ kind: 'reading', pages: 20 })
    expect(one('read 35')).toEqual({ kind: 'reading', pages: 35 })
    expect(one('15 pages')).toEqual({ kind: 'reading', pages: 15 })
  })
  it('habits by name, including verb forms and minutes', () => {
    expect(one('meditated 10 min')).toEqual({ kind: 'habit', habitId: 'm', name: 'Meditate', amount: 10 })
    expect(one('did my stretch')).toEqual({ kind: 'habit', habitId: 's', name: 'Stretch', amount: 1 })
    expect(one('Journal')).toMatchObject({ habitId: 'j' })
    expect(one('push-ups 20')).toEqual({ kind: 'habit', habitId: 'p', name: 'Push-ups', amount: 20 })
  })
  it('archived habits are not matched', () => expect(one('yoga')).toMatchObject({ kind: 'task', title: 'Yoga' }))
  it('a habit word in a longer plan is a task, not a tick', () => expect(one('buy a new journal for mum')).toMatchObject({ kind: 'task' }))
})

describe('plans, tasks and notes', () => {
  it('events take the text around the time as their title', () => {
    expect(one('lunch with Anu at 1pm tomorrow')).toEqual({ kind: 'event', title: 'Lunch with Anu', day: '2026-12-26', start: t(13), end: t(14) })
    expect(one('yoga class 5 jan 7am')).toEqual({ kind: 'event', title: 'Yoga class', day: '2027-01-05', start: t(7), end: t(8) })
  })
  it('a time without a day is today', () => expect(one('standup 15:00')).toMatchObject({ kind: 'event', day: '2026-12-25' }))
  it('a day without a time is a task for that day', () => expect(one('call mom tomorrow')).toEqual({ kind: 'task', title: 'Call mom', day: '2026-12-26' }))
  it('unclear time: a task with a reason', () => expect(one('meet Ravi at 4')).toMatchObject({ kind: 'task', title: 'Meet Ravi', why: /4 am or pm/ }))
  it('bad date: a task with a reason', () => expect(one('party 31/4')).toMatchObject({ kind: 'task', why: /31\/4/ }))
  it('explicit tasks', () => {
    expect(one('todo: renew passport')).toEqual({ kind: 'task', title: 'Renew passport' })
    expect(one('remind me to water the plants fri')).toEqual({ kind: 'task', title: 'Water the plants', day: '2026-12-25' })
  })
  it('notes', () => {
    expect(one('note: the blue mug is in the top cupboard')).toEqual({ kind: 'note', text: 'The blue mug is in the top cupboard' })
    expect(one('idea - a reading nook by the window')).toEqual({ kind: 'note', text: 'A reading nook by the window' })
  })
  it('plain text with nothing to read is a task', () => expect(one('buy milk')).toEqual({ kind: 'task', title: 'Buy milk' }))
})

describe('messy input', () => {
  it('shouting, odd spacing and trailing punctuation', () => {
    expect(one('  SPENT   120   ON   LUNCH!!! ')).toMatchObject({ kind: 'expense', amount: 12000, label: 'LUNCH!!!'.replace(/!+$/, '') })
    expect(one('Dentist TUE 3PM.')).toMatchObject({ kind: 'event', title: 'Dentist', day: '2026-12-29', start: t(15) })
  })
  it('a run-on capture', () => {
    expect(kinds('slept 7h; feeling good; 2 glasses of water, meditated 10 min and read 12 pages, chai ₹30, call bank mon 11am, note: try the new bakery'))
      .toEqual(['sleep', 'mood', 'water', 'habit', 'reading', 'expense', 'event', 'note'])
  })
  it('emoji and other scripts pass through as tasks', () => expect(one('🎂 बर्थडे')).toEqual({ kind: 'task', title: '🎂 बर्थडे' }))
  it('very long input is trimmed, not rejected', () => expect(parseCapture('x'.repeat(5000), ctx)[0].seg.length).toBe(500))
  it('an absurd amount is refused with a reason', () => expect(one('spent ₹99999999999999 on stuff')).toMatchObject({ kind: 'task', why: /amount/ }))
  it('nothing at all gives nothing', () => expect(parseCapture('  , ; ', ctx)).toEqual([]))
})
