// Quick capture: turn one line of plain text into things to save. Local rules only, no AI.
// Anything the rules can't read with confidence becomes a task with a reason, never a silent guess.
import { addDays, parseDay, type DayKey } from './day'
import { MAX_AMOUNT, parseAmount } from './money'
import type { Repeat } from './plans'
import { snapSleep, SLEEP_MAX } from './wellbeing'

export type Capture =
  | { kind: 'event'; title: string; day: DayKey; start: number; end: number }
  | { kind: 'task'; title: string; day?: DayKey; start?: number; end?: number; repeat?: Repeat; why?: string }
  | { kind: 'expense'; amount: number; label: string; category: string; day: DayKey }
  | { kind: 'reading'; pages: number }
  | { kind: 'water'; glasses: number }
  | { kind: 'sleep'; minutes: number }
  | { kind: 'mood'; mood: number; note: string }
  | { kind: 'habit'; habitId: string; name: string; amount: number }
  | { kind: 'note'; text: string }

export interface CaptureHabit { id: string; name: string; type: 'check' | 'count' | 'timer'; role?: string; archived: boolean }
export interface CaptureContext { today: DayKey; habits: CaptureHabit[]; cur?: string }

export const MAX_CAPTURE = 500

const KEYWORD = String.raw`(?:spent|paid|pay|bought|read|drank|drink|had|slept|feeling|feel|felt|mood|did|meditated|₹|rs\b|inr\b|\d)`
/** Split on ; , newlines and "and/then" before something we recognise. Commas inside 1,25,000 stay. */
export const splitCapture = (text: string) =>
  text.slice(0, MAX_CAPTURE).split(new RegExp(String.raw`\s*(?:[;\n]|(?<!\d),|,(?!\d{2,3}\b)|\s(?:and|&|then|also|plus)\s(?=${KEYWORD}))\s*`, 'i'))
    .map((s) => s.trim()).filter(Boolean).slice(0, 20)

// ---------- days ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTH_RE = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`
const pad = (n: number) => String(n).padStart(2, '0')
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate() // m is 1-based

/** A calendar date from day/month(/year); without a year, the next one ahead (or, looking back, the last one). */
const fromParts = (d: number, m: number, y: number | undefined, today: DayKey, past: boolean): DayKey | null => {
  if (y != null && y < 100) y += 2000
  const ty = Number(today.slice(0, 4))
  const ok = (yy: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(yy, m)
  if (y != null) return ok(y) ? `${y}-${pad(m)}-${pad(d)}` : null
  for (const yy of past ? [ty, ty - 1] : [ty, ty + 1, ty + 2, ty + 3, ty + 4]) {
    if (!ok(yy)) continue // 29 Feb: the next leap year
    const k = `${yy}-${pad(m)}-${pad(d)}`
    if (past ? k <= today : k >= today) return k
  }
  return null
}

interface Found<T> { value?: T; rest: string; bad?: string }

/** Find a day in the text and cut it out. `past`: an expense or a log looks back, plans look ahead. */
export function takeDay(text: string, today: DayKey, past = false): Found<DayKey> {
  const cut = (m: RegExpExecArray) => (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim()
  let m: RegExpExecArray | null
  const rel: [RegExp, number][] = [
    [/\b(?:on\s+)?(?:the\s+)?day after tomorrow\b/i, 2], [/\b(?:on\s+)?(?:tomorrow|tmrw|tmr|tomo)\b/i, 1],
    [/\b(?:on\s+)?yesterday\b/i, -1], [/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i, 0],
  ]
  for (const [re, n] of rel) if ((m = re.exec(text))) return { value: addDays(today, n), rest: cut(m) }
  if ((m = /\b(?:on\s+|by\s+)?(next\s+|this\s+|last\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|rsday|urday|r|rs|t|nes)?\b\.?/i.exec(text))) {
    const want = DAYS.indexOf(m[2].toLowerCase())
    const now = parseDay(today).getDay()
    const mod = m[1]?.trim().toLowerCase()
    const back = mod === 'last' || (past && mod !== 'next')
    const diff = back ? -(((now - want + 7) % 7) || (mod === 'last' ? 7 : 0)) : ((want - now + 7) % 7) || (mod === 'next' ? 7 : 0)
    return { value: addDays(today, diff), rest: cut(m) }
  }
  if ((m = new RegExp(String.raw`\b(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH_RE}\b\.?(?:,?\s+(\d{4}))?`, 'i').exec(text))) {
    const v = fromParts(Number(m[1]), MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, m[3] ? Number(m[3]) : undefined, today, past)
    return v ? { value: v, rest: cut(m) } : { rest: cut(m), bad: `There's no ${m[1]} ${m[2]}` }
  }
  if ((m = new RegExp(String.raw`\b(?:on\s+)?${MONTH_RE}\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?`, 'i').exec(text))) {
    const v = fromParts(Number(m[2]), MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, m[3] ? Number(m[3]) : undefined, today, past)
    return v ? { value: v, rest: cut(m) } : { rest: cut(m), bad: `There's no ${m[1]} ${m[2]}` }
  }
  // day first: 5/1 is 5 January
  if ((m = /\b(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/.exec(text))) {
    const v = fromParts(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined, today, past)
    return v ? { value: v, rest: cut(m) } : { rest: cut(m), bad: `Couldn't read the date ${m[0].replace(/^on\s+/i, '')} (day first, like 5/1 for 5 January)` }
  }
  return { rest: text }
}

// ---------- times ----------
const toMin = (h: number, min: number, mer?: string) => {
  if (min > 59) return null
  if (mer) {
    if (h < 1 || h > 12) return null
    return ((h % 12) + (/p/i.test(mer) ? 12 : 0)) * 60 + min
  }
  return h <= 23 ? h * 60 + min : null
}
const MER = String.raw`\s*([ap]\.?m\.?)`
const HM = String.raw`(\d{1,2})(?:[:.](\d{2}))?`

/** Find a clock time (and an end, or a length) and cut it out. Times without am/pm are only trusted in 24-hour form. */
export function takeTime(text: string): Found<{ start: number; end: number }> {
  const cut = (m: RegExpExecArray, t = text) => (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim()
  let m: RegExpExecArray | null
  let start: number | null = null, end: number | null = null, rest = text
  // a range: 3-5pm, 3pm to 4:30pm, 14:00-15:30, from 10pm till 1am
  if ((m = new RegExp(String.raw`\b(?:from\s+|at\s+)?${HM}(?:${MER})?\s*(?:-|–|to|till|until)\s*${HM}${MER}`, 'i').exec(text))) {
    end = toMin(Number(m[4]), Number(m[5] ?? 0), m[6])
    start = toMin(Number(m[1]), Number(m[2] ?? 0), m[3] ?? m[6])
    // 11-1pm means 11am to 1pm
    if (!m[3] && start != null && end != null && start > end && start - 720 >= 0 && start - 720 < end) start -= 720
    rest = cut(m)
  } else if ((m = /\b(?:from\s+|at\s+)?([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|to|till|until)\s*([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/i.exec(text))) {
    start = Number(m[1]) * 60 + Number(m[2]); end = Number(m[3]) * 60 + Number(m[4])
    rest = cut(m)
  } else if ((m = new RegExp(String.raw`\b(?:at\s+|@\s*|by\s+)?${HM}${MER}`, 'i').exec(text))) {
    start = toMin(Number(m[1]), Number(m[2] ?? 0), m[3])
    if (start == null) return { rest: cut(m), bad: `Couldn't read the time ${m[0].trim()}` }
    rest = cut(m)
  } else if ((m = /\b(?:at\s+|@\s*|by\s+)?(noon|midday|midnight)\b/i.exec(text))) {
    start = /mid/i.test(m[1]) && /night/i.test(m[1]) ? 0 : 720
    rest = cut(m)
  } else if ((m = /\b(?:at\s+|@\s*)?(0\d|1[3-9]|2[0-3]):([0-5]\d)\b/.exec(text))) {
    start = Number(m[1]) * 60 + Number(m[2]) // 09:00, 15:00: 24-hour, clear
    rest = cut(m)
  } else if ((m = /(?:\bat\s+|@\s*)(\d{1,2})(?:[:.](\d{2}))?\b(?!\s*(?:pages?|glass|hours?|h\b|mins?|ml|k\b|%|\/))|\b([1-9]|1[0-2])[:.]([0-5]\d)\b/i.exec(text))) {
    return { rest: cut(m), bad: `Time unclear: did you mean ${m[1] ?? m[3]}${m[2] || m[4] ? `:${m[2] ?? m[4]}` : ''} am or pm?` }
  } else return { rest: text }
  if (start == null || (end == null && m[4] != null && m[0].match(/-|–|to|till|until/))) return { rest, bad: `Couldn't read the time ${m[0].trim()}` }
  if (end == null) {
    const d = /\bfor\s+(?:(an?|half an?|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b|(an? hour|half an hour))/i.exec(rest)
    let len = 60
    if (d) {
      const n = d[3] ? (/half/i.test(d[3]) ? 0.5 : 1) : /half/i.test(d[1]) ? 0.5 : /^an?$/i.test(d[1]) ? 1 : Number(d[1])
      len = Math.round(n * (/^h|hour|hr/i.test(d[2] ?? 'h') ? 60 : 1))
      rest = cut(d, rest)
    }
    end = start + Math.min(Math.max(len, 15), 24 * 60)
  }
  if (end <= start) end += 24 * 60 // runs past midnight
  return { value: { start, end }, rest }
}

// ---------- amounts ----------
const CUR = String.raw`(?:₹|rs\.?|inr|rupees?)`
const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?|l)?\b`
/** "1.5k", "1,25,000", "120.50", "2 lakh" → minor units, without floating point. */
export const amountOf = (num: string, scale: string | undefined, cur = 'INR') => {
  const base = parseAmount(num.replace(/,/g, ''), cur)
  if (base == null) return null
  const v = base * (!scale ? 1 : /^k$/i.test(scale) ? 1000 : 100000)
  return v <= MAX_AMOUNT ? v : null
}

const CATEGORY_WORDS: [string, RegExp][] = [
  ['groceries', /grocer|vegetable|veggies|fruit|milk|bread|eggs|kirana|supermarket|bigbasket|blinkit|zepto/i],
  ['food', /lunch|dinner|breakfast|brunch|chai|tea|coffee|snack|food|pizza|biryani|dosa|swiggy|zomato|restaurant|cafe|meal/i],
  ['transport', /auto|uber|ola|cab|taxi|metro|bus|train|petrol|fuel|diesel|parking|toll|flight|rapido/i],
  ['home', /rent|electric|bill|wifi|internet|water bill|gas|maid|repair|recharge/i],
  ['health', /medicine|pharmacy|doctor|clinic|hospital|dentist|gym|chemist|tablets?/i],
  ['fun', /movie|cinema|concert|game|netflix|book|gift|party|outing|show/i],
]
export const categoryFor = (label: string) => CATEGORY_WORDS.find(([, re]) => re.test(label))?.[0] ?? 'other'

// ---------- moods ----------
const MOOD_WORDS: [number, RegExp][] = [
  [5, /^(great|amazing|fantastic|awesome|wonderful|excellent|brilliant|joyful|ecstatic)$/i],
  [4, /^(good|happy|nice|well|cheerful|calm|content|grateful|positive|better)$/i],
  [3, /^(okay|ok|fine|alright|meh|so-so|average|normal|neutral)$/i],
  [2, /^(low|sad|down|tired|meh-ish|blue|stressed|anxious|bad)$/i],
  [1, /^(rough|awful|terrible|horrible|miserable|worst|sick)$/i],
]

const clean = (s: string) => s.replace(/^[\s,.:;!?\-–]+|[\s,.:;!?\-–]+$/g, '').replace(/\s+/g, ' ').replace(/^(?:at|on|from|for|by|to)\s+|\s+(?:at|on|from|for|by|to)$/gi, '').trim()
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const stem = (name: string) => name.toLowerCase().slice(0, Math.max(4, name.length - 2))
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One piece of a capture. */
export function parseOne(seg: string, ctx: CaptureContext): Capture {
  const s = seg.trim()
  const today = ctx.today
  let m: RegExpExecArray | null

  // notes and explicit tasks
  if ((m = /^(?:note|idea|thought|remember that)\s*[:\-–]?\s+(.+)/i.exec(s))) return { kind: 'note', text: cap(m[1].trim()) }
  if ((m = /^(?:todo|to do|task|remind me to|remember to|need to|must)\s*[:\-–]?\s+(.+)/i.exec(s))) {
    const d = takeDay(m[1], today)
    const t = takeTime(d.rest)
    return { kind: 'task', title: cap(clean(t.rest)) || 'Task', ...(d.value ? { day: d.value } : {}), ...(d.bad || t.bad ? { why: d.bad ?? t.bad } : {}) }
  }

  // repeating: "pay rent every month", "water plants every day at 8am" become repeating tasks
  if ((m = /\b(?:every|each)\s+(day|morning|evening|night|weekday|week|month)\b|\b(daily|weekly|monthly|on weekdays|every weekday)\b/i.exec(s))) {
    const w = (m[1] ?? m[2]).toLowerCase()
    const repeat: Repeat = /week ?day/.test(w) ? 'weekdays' : /week/.test(w) ? 'weekly' : /month/.test(w) ? 'monthly' : 'daily'
    const d = takeDay((s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim(), today)
    const t = takeTime(d.rest)
    return { kind: 'task', title: cap(clean(t.rest)) || 'Task', repeat, day: d.value ?? today, ...(t.value ? { start: t.value.start, end: t.value.end } : {}), ...(d.bad || t.bad ? { why: d.bad ?? t.bad } : {}) }
  }

  // mood
  if ((m = /^(?:i'?m\s+|i am\s+)?(?:feeling|feel|felt|mood\s*[:\-]?|today (?:was|is|feels))\s+(?:so\s+|really\s+|very\s+|pretty\s+|quite\s+|a bit\s+|kinda\s+)?([a-z-]+|[1-5])\b(.*)$/i.exec(s))) {
    const n = /^[1-5]$/.test(m[1]) ? Number(m[1]) : MOOD_WORDS.find(([, re]) => re.test(m![1]))?.[0]
    if (n) return { kind: 'mood', mood: n, note: cap(clean(m[2])).slice(0, 80) }
    return { kind: 'task', title: cap(s), why: `Not sure how "${m[1]}" feels. Pick a face on the mood card` }
  }

  // sleep
  if ((m = /\b(?:slept|sleep|sleeping)\s+(?:for\s+)?(?:about\s+|around\s+)?(\d{1,2}(?:\.\d+)?)\s*(?:h|hrs?|hours?)?\s*(?:(\d{1,2})\s*(?:m|mins?|minutes?))?\b/i.exec(s))
    || (m = /\b(\d{1,2}(?:\.\d+)?)\s*(?:h|hrs?|hours?)\s*(?:(\d{1,2})\s*(?:m|mins?|minutes?)\s*)?(?:of\s+)?sleep\b/i.exec(s))) {
    const min = Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0)
    if (min > 0 && min <= SLEEP_MAX) return { kind: 'sleep', minutes: snapSleep(min) }
    return { kind: 'task', title: cap(s), why: 'Sleep is logged up to 12 hours' }
  }

  // water
  if ((m = /\b(\d{1,2}|an?|one|two|three|four|five)\s*(?:glass(?:es)?|cups?|bottles?)\b(?:\s+of)?(?:\s+water)?/i.exec(s)) && (/water|drank|drink|had|glass/i.test(s))) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }
    const n = words[m[1].toLowerCase()] ?? Number(m[1])
    return { kind: 'water', glasses: /bottle/i.test(m[0]) ? n * 2 : n }
  }
  if ((m = /\b(\d{2,4})\s*ml\b.*water|\bwater\b.*?\b(\d{2,4})\s*ml\b/i.exec(s))) return { kind: 'water', glasses: Math.max(1, Math.round(Number(m[1] ?? m[2]) / 250)) }
  if ((m = /^(?:drank\s+)?water\s*(?:x\s*)?(\d{1,2})$|^(\d{1,2})\s*(?:x\s*)?water$/i.exec(s))) return { kind: 'water', glasses: Number(m[1] ?? m[2]) }

  // reading
  if ((m = /\bread\s+(?:for\s+)?(\d{1,4})(?:\s*(?:pages?|pgs?|p)\b)?|\b(\d{1,4})\s*(?:pages?|pgs?)\b/i.exec(s))) {
    const pages = Number(m[1] ?? m[2])
    if (pages > 0 && pages <= 5000) return { kind: 'reading', pages }
  }

  // money: a currency mark, or a spending word and a number
  const cm = new RegExp(String.raw`${CUR}\s*${NUM}|\b${NUM}\s*(?:${CUR}|bucks)(?=\s|$|[.,!])`, 'i').exec(s)
  const verb = /\b(spent|spend|paid|pay|bought|cost|costs|gave)\b/i.test(s)
  const bare = !cm && verb ? new RegExp(String.raw`(?<![:/\d])\b${NUM}(?![:/]\d)`, 'i').exec(s) : null
  const am = cm ?? bare
  if (am) {
    const num = am[1] ?? am[3], scale = am[2] ?? am[4]
    const amount = amountOf(num, scale, ctx.cur)
    let rest = (s.slice(0, am.index) + ' ' + s.slice(am.index + am[0].length))
    const d = takeDay(rest, today, true)
    rest = d.rest.replace(/\b(?:i\s+)?(?:spent|spend|paid|pay|bought|cost|costs|gave|for|on|at|in|of|rupees?)\b/gi, ' ')
    const label = cap(clean(rest)).slice(0, 40)
    if (amount == null) return { kind: 'task', title: cap(s), why: `Couldn't read the amount ${am[0].trim()}` }
    if (d.bad) return { kind: 'task', title: cap(s), why: d.bad }
    return { kind: 'expense', amount, label, category: categoryFor(label), day: d.value ?? today }
  }

  // plans: a day and/or a time
  const d = takeDay(s, today)
  const t = takeTime(d.rest)
  if (d.bad || t.bad) return { kind: 'task', title: cap(clean(t.rest)) || cap(s), ...(d.value ? { day: d.value } : {}), why: d.bad ?? t.bad }
  if (t.value) return { kind: 'event', title: cap(clean(t.rest)) || 'Event', day: d.value ?? today, start: t.value.start, end: t.value.end }

  // a habit, by name (meditated → Meditate), when the line is mostly that
  if (!d.value) {
    for (const h of ctx.habits) {
      if (h.archived) continue
      const re = new RegExp(String.raw`\b${escape(stem(h.name))}\w*`, 'i')
      const hit = re.exec(s)
      if (!hit) continue
      const extra = clean(s.replace(hit[0], ' ').replace(/\b(?:did|done|finished|completed|complete|went|for|my|the|a|some|today|again|x)\b/gi, ' ').replace(/\b\d+(?:\.\d+)?\s*(?:h|hrs?|hours?|m|mins?|minutes?|times|reps)?\b/gi, ' '))
      if (extra.split(' ').filter(Boolean).length > 2) continue
      const num = /\b(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?|times|reps)?\b/i.exec(s)
      const amount = !num ? 1 : h.type === 'timer' ? Math.round(Number(num[1]) * (/^h/i.test(num[2] ?? '') ? 60 : 1)) : Math.round(Number(num[1]))
      if (amount > 0 && amount <= 1000) return { kind: 'habit', habitId: h.id, name: h.name, amount: h.type === 'check' ? 1 : amount }
    }
  }

  return { kind: 'task', title: cap(clean(d.rest)) || cap(s), ...(d.value ? { day: d.value } : {}) }
}

export const parseCapture = (text: string, ctx: CaptureContext) => splitCapture(text).map((seg) => ({ seg, item: parseOne(seg, ctx) }))

/** What a To-do add box makes of one line: "call bank tomorrow" is dated, "pay rent every month" repeats, "dentist 3pm" gets a time. Anything else is just the title. */
export function taskFrom(text: string, today: DayKey, day?: DayKey): { title: string; day?: DayKey; start?: number; end?: number; repeat?: Repeat } {
  const r = parseOne(text.slice(0, 200), { today, habits: [] })
  if (r.kind === 'task' && !r.why) return { title: r.title, day: r.day ?? day, start: r.start, end: r.end, repeat: r.repeat }
  if (r.kind === 'event') return { title: r.title, day: r.day, start: r.start, end: r.end }
  return { title: cap(text.trim()), day }
}
