import type { DayKey } from './day'

/** Amounts are whole minor units (paise for rupees): integers only, never decimals. */
export interface Expense {
  id: string
  amount: number
  label: string
  category: string
  day: DayKey
  /** YYYY-MM of `day`, indexed for browsing months. */
  month: string
  /** when it was added, to order a day's lines newest first */
  at: number
}

export interface Chip { label: string; amount: number; category: string }

export const CATEGORIES = [
  { id: 'food', label: 'Food', color: '#e0894f' },
  { id: 'groceries', label: 'Groceries', color: '#7fa65a' },
  { id: 'transport', label: 'Transport', color: '#4f8fc0' },
  { id: 'home', label: 'Home & bills', color: '#9a7bc8' },
  { id: 'health', label: 'Health', color: '#d0667f' },
  { id: 'fun', label: 'Fun', color: '#e8b33c' },
  { id: 'other', label: 'Other', color: '#8c7f70' },
] as const
export const categoryOf = (id: string) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1]

export const DEFAULT_CHIPS: Chip[] = [
  { label: 'Chai', amount: 3000, category: 'food' },
  { label: 'Lunch', amount: 25000, category: 'food' },
  { label: 'Auto', amount: 12000, category: 'transport' },
  { label: 'Groceries', amount: 80000, category: 'groceries' },
]
// Two-decimal currencies only: switching never changes what a stored amount means.
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'] as const
export const MAX_AMOUNT = 1e12 // minor units; far above any household expense

export const monthOf = (day: DayKey) => day.slice(0, 7)
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export const monthName = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

const locale = (cur: string) => (cur === 'INR' ? 'en-IN' : undefined)
export const minorDigits = (cur: string) => new Intl.NumberFormat('en', { style: 'currency', currency: cur }).resolvedOptions().maximumFractionDigits ?? 2

/** ₹1,25,000 for whole amounts, ₹1,25,000.50 otherwise. */
export const formatMoney = (minor: number, cur: string) => {
  const d = minorDigits(cur)
  const whole = minor % 10 ** d === 0
  return new Intl.NumberFormat(locale(cur), { style: 'currency', currency: cur, minimumFractionDigits: whole ? 0 : d, maximumFractionDigits: d }).format(minor / 10 ** d)
}
export const currencySymbol = (cur: string) =>
  new Intl.NumberFormat(locale(cur), { style: 'currency', currency: cur }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? cur

/** Parse typed text ("1,25,000", "₹250.5") into minor units without floating point; null if it isn't an amount. */
export const parseAmount = (text: string, cur: string): number | null => {
  const t = text.replace(/[\s,₹$€£¥]/g, '').replace(/^[A-Z]{3}/i, '')
  const d = minorDigits(cur)
  const m = (d ? new RegExp(`^(\\d+)(?:\\.(\\d{0,${d}}))?$`) : /^(\d+)$/).exec(t)
  if (!m) return null
  const v = Number(m[1]) * 10 ** d + Number((m[2] ?? '').padEnd(d, '0') || 0)
  return v > 0 && v <= MAX_AMOUNT ? v : null
}
/** Minor units back to editable text: 125050 → "1250.50". */
export const amountText = (minor: number, cur: string) => {
  const d = minorDigits(cur)
  const whole = Math.floor(minor / 10 ** d)
  const frac = minor % 10 ** d
  return frac ? `${whole}.${String(frac).padStart(d, '0')}` : String(whole)
}

/** Budgets are stored from the month they were set; each month uses the latest one set on or before it. */
export const budgetKey = (month: string) => `budget:${month}`
export const budgetFor = (month: string, prefs: Record<string, { key: string; value: unknown }>): number | null => {
  let best: string | undefined
  for (const k of Object.keys(prefs)) if (k.startsWith('budget:') && k.slice(7) <= month && (!best || k > best)) best = k
  const v = best ? prefs[best].value : null
  return typeof v === 'number' ? v : null
}

export const monthSummary = (expenses: Expense[], month: string, budget: number | null) => {
  const list = expenses.filter((e) => e.month === month).sort((a, b) => (a.day === b.day ? b.at - a.at : a.day < b.day ? 1 : -1))
  const spent = list.reduce((s, e) => s + e.amount, 0)
  const byCategory: Record<string, number> = {}
  for (const e of list) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount
  const left = budget == null ? null : budget - spent
  return { list, spent, byCategory, budget, left, over: left != null && left < 0 }
}
