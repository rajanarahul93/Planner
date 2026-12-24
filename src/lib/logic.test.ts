import { describe, expect, it } from 'vitest'
import { addDays, dayKey, nextMidnight, splitByDay } from './day'
import { dayStreak, entryId, habitStreak, progress, stage, valueOn, xpOn, type Entry, type Habit } from './habits'

const at = (s: string) => new Date(s).getTime() // local time (TZ=America/New_York)
const h = (over: Partial<Habit> = {}): Habit =>
  ({ id: 'h', name: 'H', icon: 'x', color: 'sky', type: 'check', target: 1, order: 0, archived: false, ...over })
const entries = (habitId: string, days: Record<string, number>) =>
  Object.fromEntries(Object.entries(days).map(([day, value]) => [entryId(habitId, day), { id: entryId(habitId, day), habitId, day, value } as Entry]))

describe('local days', () => {
  it('keys by local date, not UTC', () => {
    expect(dayKey(at('2026-03-01T23:30:00'))).toBe('2026-03-01') // 04:30 UTC next day
  })
  it('addDays survives DST changes', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(addDays('2026-11-01', -1)).toBe('2026-10-31')
  })
  it('nextMidnight on a 23-hour DST day', () => {
    expect(nextMidnight(at('2026-03-08T10:00:00')) - at('2026-03-08T00:00:00')).toBe(23 * 3600e3)
  })
  it('splits a timer across midnight', () => {
    expect(splitByDay(at('2026-05-01T23:55:00'), at('2026-05-02T00:07:00'))).toEqual({ '2026-05-01': 300, '2026-05-02': 420 })
  })
})

describe('habits', () => {
  it('progress and stages', () => {
    const t = h({ type: 'timer', target: 10 })
    expect(progress(t, 300)).toBe(0.5)
    expect(stage(0)).toBe('bud')
    expect(stage(0.5)).toBe('half')
    expect(stage(progress(t, 900))).toBe('bloom')
  })
  it('running timer counts live, split by day', () => {
    const t = h({ type: 'timer', target: 10 })
    const e = entries('h', { '2026-05-02': 60 })
    const timers = { h: at('2026-05-01T23:58:00') }
    const now = at('2026-05-02T00:03:00')
    expect(valueOn(t, '2026-05-02', e, timers, now)).toBe(60 + 180)
    expect(valueOn(t, '2026-05-01', e, timers, now)).toBe(120)
  })
  it('streak counts back from today, or yesterday if today is open', () => {
    const c = h()
    const e = entries('h', { '2026-05-01': 1, '2026-05-02': 1, '2026-05-03': 1, '2026-04-29': 1 })
    expect(habitStreak(c, '2026-05-03', e, {})).toBe(3)
    expect(habitStreak(c, '2026-05-04', e, {})).toBe(3)
    expect(habitStreak(c, '2026-05-05', e, {})).toBe(0)
  })
  it('partial count is not a completed day; day streak needs any completion', () => {
    const w = h({ id: 'w', type: 'count', target: 8 })
    const c = h()
    const e = { ...entries('w', { '2026-05-01': 8, '2026-05-02': 5 }), ...entries('h', { '2026-05-02': 1 }) }
    expect(habitStreak(w, '2026-05-02', e, {})).toBe(1)
    expect(dayStreak([w, c], '2026-05-02', e, {})).toBe(2)
    expect(xpOn([w, c], '2026-05-02', e, {})).toBe(10)
  })
})
