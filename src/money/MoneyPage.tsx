import { useEffect, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { addMonths, amountText, CATEGORIES, categoryOf, CURRENCIES, currencySymbol, formatMoney, monthName, monthOf, parseAmount, type Chip, type Expense } from '../lib/money'
import { useStore } from '../store'
import { BudgetBar, headline, Receipt, RollingNumber, useMoney, Chips } from './Money'

const panel = 'rounded-[24px] bg-card p-4 shadow-soft md:p-5'
const btn = 'flex h-11 items-center justify-center gap-1.5 rounded-full px-4 font-semibold'
const close = (el: Element | null) => el?.closest('dialog')?.close()

function AmountInput({ id, value, onChange, cur, label = 'Amount' }: { id: string; value: string; onChange: (v: string) => void; cur: string; label?: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      <span className="relative block">
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-soft">{currencySymbol(cur)}</span>
        <input id={id} className={`${field} num pl-8`} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" />
      </span>
    </label>
  )
}

function ExpenseForm({ expense, cur, defaultDay, onDone }: { expense?: Expense; cur: string; defaultDay: string; onDone?: (el: Element) => void }) {
  const { addExpense, saveExpense } = useStore()
  const [amount, setAmount] = useState(expense ? amountText(expense.amount, cur) : '')
  const [label, setLabel] = useState(expense?.label ?? '')
  const [category, setCategory] = useState(expense?.category ?? 'food')
  const [day, setDay] = useState(expense?.day ?? defaultDay)
  const [error, setError] = useState('')
  useEffect(() => { if (!expense) setDay(defaultDay) }, [defaultDay, expense])
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const v = parseAmount(amount, cur)
    if (v == null) return setError(`Enter an amount like 250 or 1,250.50`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setError('Pick a date')
    setError('')
    if (expense) saveExpense({ ...expense, amount: v, label, category, day })
    else { addExpense({ amount: v, label, category, day }); setAmount(''); setLabel('') }
    onDone?.(e.currentTarget)
  }
  const pre = expense ? 'e' : 'n'
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <AmountInput id={`${pre}-amount`} value={amount} onChange={setAmount} cur={cur} />
      <label className="block"><span className="mb-1 block text-sm font-semibold">What for</span>
        <input className={field} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="e.g. Groceries" /></label>
      <label className="block"><span className="mb-1 block text-sm font-semibold">Category</span>
        <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select></label>
      <label className="block"><span className="mb-1 block text-sm font-semibold">Date</span>
        <input type="date" className={field} value={day} onChange={(e) => setDay(e.target.value)} required /></label>
      <p className="text-sm font-semibold text-[#8f3b22] sm:col-span-2" role="alert">{error}</p>
      <button className={`${btn} bg-accent text-accent-ink shadow-soft sm:col-span-2`}>{expense ? 'Save' : <><Plus size={17} aria-hidden /> Add expense</>}</button>
    </form>
  )
}

function BudgetForm({ month, budget, cur }: { month: string; budget: number | null; cur: string }) {
  const setBudget = useStore((s) => s.setBudget)
  const [text, setText] = useState(budget != null ? amountText(budget, cur) : '')
  const [error, setError] = useState('')
  useEffect(() => setText(budget != null ? amountText(budget, cur) : ''), [budget, cur])
  return (
    <form id="budget" className="flex flex-wrap items-end gap-2" noValidate onSubmit={(e) => {
      e.preventDefault()
      const v = parseAmount(text, cur)
      if (v == null) return setError('Enter a budget like 25,000')
      setError('')
      setBudget(month, v)
    }}>
      <div className="w-60"><AmountInput id="budget-amount" value={text} onChange={setText} cur={cur} label={`Budget from ${monthName(month)}`} /></div>
      <button className={`${btn} bg-accent text-accent-ink shadow-soft`}>{budget != null ? 'Update' : 'Set budget'}</button>
      {budget != null && <button type="button" onClick={() => setBudget(month, null)} className={`${btn} border border-line`}>No budget</button>}
      <p className="w-full text-sm font-semibold text-[#8f3b22]" role="alert">{error}</p>
    </form>
  )
}

function ChipsEditor({ chips, cur }: { chips: Chip[]; cur: string }) {
  const setChips = useStore((s) => s.setChips)
  const [rows, setRows] = useState(() => chips.map((c) => ({ ...c, text: amountText(c.amount, cur) })))
  const [error, setError] = useState('')
  useEffect(() => setRows(chips.map((c) => ({ ...c, text: amountText(c.amount, cur) }))), [chips, cur])
  const edit = (i: number, p: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <form id="chips" noValidate onSubmit={(e) => {
      e.preventDefault()
      const parsed = rows.map((r) => ({ label: r.label, category: r.category, amount: parseAmount(r.text, cur) }))
      if (parsed.some((p) => !p.label.trim() || p.amount == null)) return setError('Each chip needs a name and an amount.')
      setError('')
      setChips(parsed as Chip[])
    }} className="space-y-2">
      {rows.map((r, i) => (
        <fieldset key={i} className="flex flex-wrap items-start gap-2 rounded-2xl bg-paper p-2">
          <legend className="sr-only">Chip {i + 1}</legend>
          <label className="min-w-28 flex-1"><span className="mb-1 block text-sm font-semibold">Name</span>
            <input className={field} value={r.label} maxLength={20} onChange={(e) => edit(i, { label: e.target.value })} /></label>
          <div className="w-28"><AmountInput id={`chip-${i}`} label="Amount" value={r.text} onChange={(v) => edit(i, { text: v })} cur={cur} /></div>
          <label className="w-36"><span className="mb-1 block text-sm font-semibold">Category</span>
            <select className={field} value={r.category} onChange={(e) => edit(i, { category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select></label>
          <button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${r.label || 'chip'}`} className="grid size-11 self-end place-items-center rounded-full hover:bg-paper-2"><X size={18} aria-hidden /></button>
        </fieldset>
      ))}
      <p className="text-sm font-semibold text-[#8f3b22]" role="alert">{error}</p>
      <div className="flex flex-wrap gap-2">
        {rows.length < 8 && <button type="button" onClick={() => setRows((x) => [...x, { label: '', amount: 0, category: 'other', text: '' }])} className={`${btn} border border-line`}><Plus size={16} aria-hidden /> Add chip</button>}
        <button className={`${btn} bg-accent text-accent-ink shadow-soft`}>Save chips</button>
      </div>
    </form>
  )
}

export default function MoneyPage() {
  const thisMonth = monthOf(useMoney().today)
  const [month, setMonth] = useState(thisMonth)
  const m = useMoney(month)
  const { deleteExpense, setCurrency } = useStore()
  const [editing, setEditing] = useState<Expense | null>(null)
  const h = headline(m.left, m.spent, m.cur)
  const isNow = month === thisMonth
  const cats = CATEGORIES.filter((c) => m.byCategory[c.id]).sort((a, b) => m.byCategory[b.id] - m.byCategory[a.id])
  const maxCat = Math.max(1, ...cats.map((c) => m.byCategory[c.id]))

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Money</h1>
          <p className="text-ink-soft">Spending for the month, against a budget you set.</p>
        </div>
        <nav aria-label="Month" className="flex items-center gap-1 rounded-full bg-card p-1 shadow-soft">
          <button onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month" className="grid size-11 place-items-center rounded-full hover:bg-paper-2"><ChevronLeft size={20} aria-hidden /></button>
          <p className="min-w-36 text-center font-semibold" aria-live="polite">{monthName(month)}</p>
          <button onClick={() => setMonth(addMonths(month, 1))} disabled={isNow} aria-label="Next month" className="grid size-11 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-35"><ChevronRight size={20} aria-hidden /></button>
        </nav>
      </header>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-4 md:space-y-6">
          <section aria-labelledby="sum-h" className="rounded-[28px] p-5 md:p-6" style={{ background: 'radial-gradient(130% 95% at 0% 0%, rgb(255 255 255 / 0.75) 0%, transparent 55%), linear-gradient(155deg, #f1f5e8, #dfe8cf)', boxShadow: 'inset 1px 1px 0 rgb(255 255 255 / 0.8), 0 10px 30px -12px rgb(46 36 25 / 0.35)' }}>
            <h2 id="sum-h" className="sr-only">{monthName(month)} summary</h2>
            <p className={`text-6xl leading-none md:text-7xl ${m.over ? 'text-[#8f3b22]' : ''}`}><RollingNumber text={h.value} /></p>
            <p className="mt-2 font-medium text-ink-soft">{h.label.replace('this month', isNow ? 'this month' : `in ${monthName(month)}`)}
              {m.budget != null && <> · <span className="num">{formatMoney(m.spent, m.cur)}</span> of <span className="num">{formatMoney(m.budget, m.cur)}</span> spent</>}</p>
            {m.over && <p className="mt-2 text-sm text-ink-soft">That's okay. Next month starts fresh with the same budget.</p>}
            <div className="mt-4"><BudgetBar spent={m.spent} budget={m.budget} /></div>
            <div className="mt-5 border-t border-[#cfdcbc] pt-4"><BudgetForm month={month} budget={m.budget} cur={m.cur} /></div>
          </section>

          <section aria-labelledby="add-h" className={panel}>
            <h2 id="add-h" className="mb-3 font-serif text-2xl">Add an expense</h2>
            {isNow && <div className="mb-3"><Chips chips={m.chips} cur={m.cur} day={m.today} /></div>}
            <ExpenseForm cur={m.cur} defaultDay={isNow ? m.today : `${month}-01`} />
          </section>

          {cats.length > 0 && (
            <section aria-labelledby="cat-h" className={panel}>
              <h2 id="cat-h" className="mb-3 font-serif text-2xl">By category</h2>
              <ul className="space-y-2.5">
                {cats.map((c) => (
                  <li key={c.id}>
                    <div className="flex justify-between text-sm"><span className="font-semibold">{c.label}</span><span className="num">{formatMoney(m.byCategory[c.id], m.cur)}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-paper-2"><div className="h-full origin-left rounded-full" style={{ background: c.color, transform: `scaleX(${m.byCategory[c.id] / maxCat})` }} /></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-4 md:space-y-6">
          <section aria-labelledby="rec-h">
            <h2 id="rec-h" className="sr-only">{monthName(month)} receipt</h2>
            <Receipt lines={m.list} cur={m.cur} title={monthName(month)} empty={`No spending in ${monthName(month)}${isNow ? ' yet' : ''}.`}
              actions={(e) => (
                <span className="flex shrink-0">
                  <button onClick={() => setEditing(e)} aria-label={`Edit ${e.label || categoryOf(e.category).label}`} className="grid size-11 place-items-center rounded-full hover:bg-black/5"><Pencil size={15} aria-hidden /></button>
                  <button onClick={() => deleteExpense(e.id)} aria-label={`Delete ${e.label || categoryOf(e.category).label}`} className="grid size-11 place-items-center rounded-full text-[#8f3b22] hover:bg-black/5"><Trash2 size={15} aria-hidden /></button>
                </span>
              )} />
            {m.list.length > 0 && <p className="mt-2 px-3 text-right text-sm font-semibold">Total <span className="num">{formatMoney(m.spent, m.cur)}</span></p>}
          </section>

          <section aria-labelledby="chips-h" className={panel}>
            <h2 id="chips-h" className="font-serif text-2xl">Quick-add chips</h2>
            <p className="mb-3 text-sm text-ink-soft">One tap adds these on the Today page.</p>
            <ChipsEditor chips={m.chips} cur={m.cur} />
          </section>

          <section aria-labelledby="cur-h" className={panel}>
            <h2 id="cur-h" className="font-serif text-2xl">Currency</h2>
            <label className="mt-2 block max-w-56"><span className="mb-1 block text-sm font-semibold">Show amounts in</span>
              <select className={field} value={m.cur} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c} ({currencySymbol(c)})</option>)}
              </select></label>
            <p className="mt-2 text-sm text-ink-soft">Amounts are not converted, only shown in the new currency.</p>
          </section>
        </div>
      </div>
      {editing && (
        <Modal title="Edit expense" onClose={() => setEditing(null)}>
          <ExpenseForm expense={editing} cur={m.cur} defaultDay={editing.day} onDone={(el) => close(el)} />
        </Modal>
      )}
    </div>
  )
}
