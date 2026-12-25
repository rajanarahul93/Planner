import { addDays, type DayKey } from './day'
import { count } from './text'

/** Hours slept, saved to the day you woke up. No row = not logged; minutes 0 = logged as no sleep. */
export interface SleepRow { day: DayKey; minutes: number }
/** One mood per day, 1 (rough) to 5 (great), with an optional one-line note. */
export interface MoodRow { day: DayKey; mood: number; note: string }

export const SLEEP_STEP = 15
export const SLEEP_MAX = 12 * 60
export const snapSleep = (min: number) => Math.max(0, Math.min(SLEEP_MAX, Math.round(min / SLEEP_STEP) * SLEEP_STEP))

/** The sleep dial is a half circle over its centre: 0h at the left end, 12h at the right. */
export const sleepFromPoint = (x: number, y: number, cx: number, cy: number) => {
  // below the centre line, snap to whichever end is nearer
  const a = y > cy ? (x < cx ? Math.PI : 0) : Math.atan2(cy - y, x - cx)
  return snapSleep((1 - a / Math.PI) * SLEEP_MAX)
}
export const sleepAngle = (min: number) => Math.PI * (1 - min / SLEEP_MAX) // radians, π = 0h (left), 0 = 12h (right)

export const formatSleep = (min: number | null | undefined) =>
  min == null ? 'Not logged' : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`
export const sleepText = (min: number | null | undefined) =>
  min == null ? 'Not logged' : `${count(Math.floor(min / 60), 'hour')} ${count(min % 60, 'minute')}`

/** The 7 days ending today, oldest first; minutes is null when that day isn't logged. */
export const sleepWeek = (today: DayKey, sleep: Record<string, SleepRow>) =>
  Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6)
    return { day, minutes: sleep[day]?.minutes ?? null }
  })

/** Box breathing stand-in: 4 s in, 6 s out. */
export const BREATH_IN = 4000
export const BREATH_OUT = 6000
export const breathPhase = (elapsed: number) => {
  const t = elapsed % (BREATH_IN + BREATH_OUT)
  return t < BREATH_IN
    ? { phase: 'in' as const, left: Math.ceil((BREATH_IN - t) / 1000), k: t / BREATH_IN }
    : { phase: 'out' as const, left: Math.ceil((BREATH_IN + BREATH_OUT - t) / 1000), k: 1 - (t - BREATH_IN) / BREATH_OUT }
}

/**
 * Whole finished minutes of a breathing session that the meditate timer didn't already count.
 * busy: the spans the meditate timer was running during the session.
 */
export const breatheCredit = (start: number, end: number, busy: [number, number][]) => minuteEnds(start, end, busy).length

/** When each finished minute of a session ended, counting only time outside `busy`; each is booked to its own day. */
export const minuteEnds = (start: number, end: number, busy: [number, number][]) => {
  const spans = busy.map(([a, b]) => [Math.max(a, start), Math.min(b, end)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const free: [number, number][] = []
  let cur = start
  for (const [a, b] of spans) {
    if (a > cur) free.push([cur, a])
    cur = Math.max(cur, b)
  }
  if (end > cur) free.push([cur, end])
  const out: number[] = []
  let have = 0 // ms of the current minute already done
  for (const [a, b] of free) {
    let t = a
    while (t + (60_000 - have) <= b) {
      t += 60_000 - have
      out.push(t)
      have = 0
    }
    have += b - t
  }
  return out
}

/** One colour per mood, used by the faces, the journal month and the year view. */
export const MOODS = [
  { mood: 1, label: 'Rough', color: '#a9bdd2' },
  { mood: 2, label: 'Low', color: '#c3b4e0' },
  { mood: 3, label: 'Okay', color: '#f1d68f' },
  { mood: 4, label: 'Good', color: '#f6bb83' },
  { mood: 5, label: 'Great', color: '#f8a46f' },
] as const
