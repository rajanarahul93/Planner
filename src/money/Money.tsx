import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { Card } from '../cards/DayCards'
import { parseDay } from '../lib/day'
import { useMedia, useToday } from '../lib/hooks'
import { budgetFor, categoryOf, DEFAULT_CHIPS, formatMoney, monthName, monthOf, monthSummary, type Chip, type Expense } from '../lib/money'
import { pref, useStore } from '../store'

/** Digits roll to their new value, like an odometer. Transform only; no roll under reduced motion. */
export function RollingNumber({ text, className = '' }: { text: string; className?: string }) {
  const chars = [...text]
  return (
    <span className={`num inline-flex leading-none ${className}`} role="img" aria-label={text}>
      {chars.map((c, i) => {
        const key = chars.length - i // keyed from the right, so units stay units as the number grows
        if (!/\d/.test(c)) return <span key={`s${key}`} aria-hidden>{c}</span>
        return (
          <span key={`d${key}`} aria-hidden className="relative inline-block h-[1em] w-[0.6em] overflow-hidden">
            <span className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-700 ease-[cubic-bezier(.2,.9,.25,1)] motion-reduce:transition-none"
              style={{ transform: `translateY(${-Number(c)}em)` }}>
              {'0123456789'.split('').map((d) => <span key={d} className="block h-[1em] text-center">{d}</span>)}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/** Spent against budget. Over budget: the bar fills and turns a calm terracotta. */
export function BudgetBar({ spent, budget }: { spent: number; budget: number | null }) {
  if (budget == null) return null
  const k = Math.min(1, spent / budget)
  const over = spent > budget
  return (
    <div className="h-3 overflow-hidden rounded-full bg-white/70 shadow-[inset_0_1px_2px_rgb(46_36_25/0.15)]" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(spent, budget)}
      aria-label={over ? 'Budget used up' : `${Math.round(k * 100)}% of budget spent`}>
      <div className="h-full origin-left rounded-full transition-transform duration-700 motion-reduce:transition-none"
        style={{ transform: `scaleX(${k})`, background: over ? 'repeating-linear-gradient(135deg, #c8643f 0 8px, #b5552f 8px 16px)' : k > 0.85 ? 'linear-gradient(90deg, #8fb26a, #d9a441)' : 'linear-gradient(90deg, #9cc27a, #6f9d50)' }} />
    </div>
  )
}

/** The headline for a month: what's left, how far over, or just what's spent when there's no budget. */
export const headline = (left: number | null, spent: number, cur: string) =>
  left == null ? { value: formatMoney(spent, cur), label: 'spent this month' }
    : left < 0 ? { value: formatMoney(-left, cur), label: 'over budget this month' }
    : { value: formatMoney(left, cur), label: 'left this month' }

const lineDate = (day: string) => parseDay(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Paper receipt with a torn bottom edge. A new expense prints at the top: it slides out of the slot. */
export function Receipt({ lines, cur, empty, title, actions }: { lines: Expense[]; cur: string; empty: string; title?: string; actions?: (e: Expense) => ReactNode }) {
  const first = useRef(true)
  useEffect(() => { first.current = false }, [])
  return (
    <div className="relative">
      <div className="relative z-10 h-3 rounded-full bg-[#3b3229] shadow-[inset_0_2px_3px_rgb(0_0_0/0.6),0_1px_0_rgb(255_255_255/0.5)]" aria-hidden />
      <div className="-mt-1.5 overflow-hidden px-2">
        <div className="receipt-paper px-4 pt-4 pb-6 text-[#3a3128]">
          {title && <p className="mb-1 text-center text-[11px] font-bold tracking-[0.2em] uppercase opacity-60">{title}</p>}
          {lines.length ? (
            <ul className="text-sm">
              <AnimatePresence initial={false}>
                {lines.map((e) => (
                  <motion.li key={e.id} layout="position" initial={first.current ? false : { y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
                    className="flex min-h-9 items-center gap-2 border-b border-dashed border-[#d9cdb9] py-1 last:border-0">
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: categoryOf(e.category).color }} />
                    <span className="min-w-0 flex-1 truncate">{e.label || categoryOf(e.category).label}<span className="sr-only">, {categoryOf(e.category).label}</span></span>
                    <span className="num shrink-0 text-xs opacity-70">{lineDate(e.day)}</span>
                    <span className="num shrink-0 font-semibold">{formatMoney(e.amount, cur)}</span>
                    {actions?.(e)}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          ) : <p className="py-3 text-center text-sm opacity-75">{empty}</p>}
        </div>
      </div>
    </div>
  )
}

export const useMoney = (month?: string) => {
  const today = useToday()
  const m = month ?? monthOf(today)
  const expenses = useStore((s) => s.expenses)
  const prefs = useStore((s) => s.prefs)
  const cur = pref<string>({ prefs }, 'currency', 'INR')
  const chips = pref<Chip[]>({ prefs }, 'chips', DEFAULT_CHIPS)
  return { today, month: m, cur, chips, ...monthSummary(Object.values(expenses), m, budgetFor(m, prefs)) }
}

export function Chips({ chips, cur, day }: { chips: Chip[]; cur: string; day: string }) {
  const addExpense = useStore((s) => s.addExpense)
  return (
    <div className="-mx-1 flex gap-2 px-1 py-1 max-sm:snap-x max-sm:overflow-x-auto max-sm:pr-10 max-sm:[mask-image:linear-gradient(90deg,#000_78%,transparent)] sm:flex-wrap" role="group" aria-label="Quick add, scrolls sideways on small screens">
      {chips.map((c, i) => (
        <button key={i} onClick={() => addExpense({ amount: c.amount, label: c.label, category: c.category, day })}
          aria-label={`Add ${c.label}, ${formatMoney(c.amount, cur)}`}
          className="flex min-h-11 shrink-0 snap-start items-center gap-1.5 rounded-full border border-[#cfdcbc] bg-white/80 px-3.5 text-sm font-semibold shadow-[0_1px_0_rgb(255_255_255),0_2px_6px_-2px_rgb(46_36_25/0.2)] transition-transform hover:-translate-y-px">
          <span aria-hidden className="size-2 rounded-full" style={{ background: categoryOf(c.category).color }} />
          {c.label} <span className="num font-medium text-ink-soft">{formatMoney(c.amount, cur)}</span>
        </button>
      ))}
    </div>
  )
}

/** Today: what's left, the budget bar, quick-add chips, and the top of the receipt. */
export function MoneyCard() {
  const { today, month, cur, chips, list, spent, budget, left, over } = useMoney()
  const h = headline(left, spent, cur)
  const phone = useMedia('(max-width: 639px)')
  return (
    <Card id="money-h" tint="money" title="Money" sub={monthName(month)}
      action={<Link to="/app/money" className="flex min-h-11 items-center gap-0.5 rounded-full px-3 text-sm font-semibold text-ink-soft hover:bg-white/50">Open <ChevronRight size={16} aria-hidden /></Link>}>
      <div className="mt-3">
        <p className={`text-[44px] leading-none ${over ? 'text-[#8f3b22]' : ''}`}><RollingNumber text={h.value} /></p>
        <p className="mt-1.5 text-sm font-medium text-ink-soft" aria-live="polite">
          <span className="sr-only">{h.value} </span>{h.label}
          {budget != null && <> · <span className="num">{formatMoney(spent, cur)}</span> of <span className="num">{formatMoney(budget, cur)}</span></>}
        </p>
      </div>
      <div className="mt-3">
        {budget != null ? <BudgetBar spent={spent} budget={budget} />
          : <Link to="/app/money#budget" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-2">Set a monthly budget</Link>}
      </div>
      <div className="mt-3"><Chips chips={chips} cur={cur} day={today} /></div>
      <div className="mt-3"><Receipt lines={list.slice(0, phone ? 2 : 3)} cur={cur} empty="Nothing spent yet this month." /></div>
    </Card>
  )
}
