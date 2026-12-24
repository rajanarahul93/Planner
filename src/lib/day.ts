// All dates are stored as local-day keys (YYYY-MM-DD in the user's own time zone).
export type DayKey = string

const pad = (n: number) => String(n).padStart(2, '0')

export const dayKey = (d: Date | number = new Date()): DayKey => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}

export const parseDay = (k: DayKey) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Shift a day key by n calendar days (DST-safe: works on calendar fields, not ms). */
export const addDays = (k: DayKey, n: number): DayKey => {
  const d = parseDay(k)
  d.setDate(d.getDate() + n)
  return dayKey(d)
}

/** The next local midnight after t, in epoch ms. */
export const nextMidnight = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
}

/** Split [start, end) into seconds per local day, so time past midnight lands on the next day. */
export const splitByDay = (start: number, end: number): Record<DayKey, number> => {
  const out: Record<DayKey, number> = {}
  let t = start
  while (t < end) {
    const stop = Math.min(nextMidnight(t), end)
    const k = dayKey(t)
    out[k] = (out[k] ?? 0) + (stop - t) / 1000
    t = stop
  }
  return out
}
