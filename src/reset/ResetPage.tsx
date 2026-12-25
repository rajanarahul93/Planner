import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, Flag, Moon, NotebookPen, Plus, Sprout, Timer, Wallet } from 'lucide-react'
import { field } from '../cards/HabitDialog'
import { Face } from '../cards/DayCards'
import { addDays, parseDay, type DayKey } from '../lib/day'
import { useToday } from '../lib/hooks'
import { formatMoney } from '../lib/money'
import { clock, goalProgress, weekStart, type Plan } from '../lib/plans'
import { littleData, weekSummary, type WeekSummary } from '../lib/review'
import { formatSleep, MOODS } from '../lib/wellbeing'
import { pref, useStore } from '../store'
import { count, plural } from '../lib/text'

const STEPS = ['What went well', 'What can wait', 'What\u2019s next', 'Plan the week'] as const
const range = (week: DayKey) => `${parseDay(week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${parseDay(addDays(week, 6)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
const weekday = (d: DayKey) => parseDay(d).toLocaleDateString(undefined, { weekday: 'long' })
type Choice = 'move' | 'keep' | 'drop'

function useSummary(week: DayKey) {
  const s = useStore()
  const today = useToday()
  return weekSummary(s, week, today)
}

function Tile({ icon: Icon, children, tint }: { icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>; children: ReactNode; tint: string }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl p-3 shadow-[inset_1px_1px_0_#fff]" style={{ background: tint }}>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/70"><Icon size={19} aria-hidden /></span>
      <span className="leading-snug">{children}</span>
    </li>
  )
}

function Stats({ s }: { s: WeekSummary }) {
  const cur = useStore((x) => pref(x, 'currency', 'INR'))
  const mood = s.mood != null ? MOODS[Math.round(s.mood) - 1] : null
  const tiles: ReactNode[] = []
  if (s.habitDays) tiles.push(<Tile key="h" icon={Sprout} tint="#e9f3e1"><b>{s.habitsDone}</b> {plural(s.habitsDone, 'habit')} done, on <b>{s.habitDays}</b> of {count(s.days, 'day')}{s.bestDay ? <>. {weekday(s.bestDay)} was your fullest day.</> : '.'}</Tile>)
  if (mood) tiles.push(<Tile key="m" icon={() => <span className="block size-6"><Face mood={mood.mood} /></span>} tint="#fdf1e6">Mostly <b>{mood.label.toLowerCase()}</b>, over {s.moods} {s.moods === 1 ? 'day' : 'days'} you noted.</Tile>)
  if (s.sleep != null) tiles.push(<Tile key="s" icon={Moon} tint="#f0f0f9">About <b>{formatSleep(s.sleep)}</b> of sleep a night.</Tile>)
  if (s.pages) tiles.push(<Tile key="p" icon={BookOpen} tint="#fbefe0"><b>{s.pages}</b> {plural(s.pages, 'page')} read.</Tile>)
  if (s.minutes) tiles.push(<Tile key="t" icon={Timer} tint="#f3ecfa"><b>{s.minutes}</b> {plural(s.minutes, 'minute')} of practice.</Tile>)
  if (s.journal) tiles.push(<Tile key="j" icon={NotebookPen} tint="#f9e6e1"><b>{s.journal}</b> journal {s.journal === 1 ? 'page' : 'pages'}.</Tile>)
  if (s.finished.length) tiles.push(<Tile key="f" icon={Check} tint="#e7f1ee"><b>{s.finished.length}</b> {s.finished.length === 1 ? 'task' : 'tasks'} finished: {s.finished.slice(0, 3).map((p) => p.title).join(', ')}{s.finished.length > 3 ? '…' : ''}</Tile>)
  if (s.spent) tiles.push(<Tile key="x" icon={Wallet} tint="#f1f5e8"><b>{formatMoney(s.spent, cur)}</b> spent.</Tile>)
  return (
    <>
      {littleData(s) && <p className="rounded-2xl bg-paper-2/70 p-4 text-ink-soft">This week was quiet on paper, and that's fine. Some weeks are for living, not logging. Anything at all that felt good counts.</p>}
      {tiles.length > 0 && <ul className="mt-3 grid gap-2 sm:grid-cols-2">{tiles}</ul>}
    </>
  )
}

function Question({ id, label, hint, value, onChange, disabled }: { id: string; label: string; hint: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="mt-5 block">
      <span className="block font-serif text-xl">{label}</span>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} maxLength={2000} rows={3} placeholder={hint}
        className="lined mt-2 block w-full resize-y rounded-2xl border border-line bg-[#fffaf0] px-4 text-[16px] leading-8 disabled:opacity-80" style={{ paddingTop: 16 }} />
    </label>
  )
}

function Leftovers({ open, choices, setChoice, readOnly }: { open: Plan[]; choices: Record<string, Choice>; setChoice: (id: string, c: Choice) => void; readOnly?: boolean }) {
  const today = useToday()
  const togglePlan = useStore((s) => s.togglePlan)
  if (!open.length) return <p className="mt-3 rounded-2xl bg-paper-2/70 p-4 text-ink-soft">Nothing left over. A clean slate for next week.</p>
  return (
    <ul className="mt-3 space-y-2">
      {open.map((p) => (
        <li key={p.id} className="rounded-2xl bg-[#fbecdc] p-3 shadow-[inset_1px_1px_0_#fff]">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => togglePlan(p.id)} disabled={readOnly} aria-label={`${p.title}: mark done`} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full">
              <span className="size-6 rounded-full border-2 border-[#b89a72] bg-white/70" />
            </button>
            <div className="min-w-0">
              <p className="font-medium">{p.title}</p>
              <p className="text-xs text-ink-soft">{p.day ? (p.day < today ? `Was for ${parseDay(p.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}` : parseDay(p.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })) : 'No date'}</p>
            </div>
          </div>
          <fieldset className="mt-2" disabled={readOnly}>
            <legend className="sr-only">What to do with {p.title}</legend>
            <div className="grid grid-cols-3 gap-1 rounded-full bg-white/60 p-1">
              {(['move', 'keep', 'drop'] as const).map((c) => (
                <label key={c} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-full text-sm font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${(choices[p.id] ?? 'move') === c ? (c === 'drop' ? 'bg-[#8f3b22] text-white' : 'bg-accent text-accent-ink') : 'text-ink-soft'}`}>
                  <input type="radio" name={`c-${p.id}`} className="sr-only" checked={(choices[p.id] ?? 'move') === c} onChange={() => setChoice(p.id, c)} />
                  {c === 'move' ? 'Next week' : c === 'keep' ? 'Keep' : 'Let go'}
                </label>
              ))}
            </div>
          </fieldset>
        </li>
      ))}
    </ul>
  )
}

function NextUp({ week }: { week: DayKey }) {
  const goals = useStore((s) => s.goals)
  const plans = useStore((s) => s.plans)
  const next = addDays(week, 7)
  const events = Object.values(plans).filter((p) => p.kind === 'event' && p.day && p.day >= next && p.day <= addDays(next, 6))
  const steps = Object.values(goals).filter((g) => goalProgress(g) < 100).flatMap((g) => { const s = g.steps.find((x) => !x.done); return s ? [{ g, s }] : [] }).slice(0, 4)
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <div className="rounded-2xl bg-[#eef1fb] p-4">
        <p className="flex items-center gap-2 font-semibold"><CalendarDays size={17} aria-hidden /> Next week</p>
        <p className="text-sm text-ink-soft">{events.length ? `${events.length} ${events.length === 1 ? 'event' : 'events'} so far: ${events.slice(0, 3).map((e) => e.title).join(', ')}${events.length > 3 ? '…' : ''}` : 'Nothing booked yet. Room to breathe.'}</p>
      </div>
      <div className="rounded-2xl bg-[#f6efe2] p-4">
        <p className="flex items-center gap-2 font-semibold"><Flag size={17} aria-hidden /> Next small steps</p>
        {steps.length ? <ul className="text-sm text-ink-soft">{steps.map(({ g, s }) => <li key={s.id}>{s.text} <span className="opacity-75">· {g.title}</span></li>)}</ul>
          : <p className="text-sm text-ink-soft">No open goals. <Link to="/app/goals" className="font-semibold text-ink underline underline-offset-2">Add one</Link> if something's calling you.</p>}
      </div>
    </div>
  )
}

function PlanWeek({ week, readOnly }: { week: DayKey; readOnly?: boolean }) {
  const plans = useStore((s) => s.plans)
  const savePlan = useStore((s) => s.savePlan)
  const next = addDays(week, 7)
  const days = Array.from({ length: 7 }, (_, i) => addDays(next, i))
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(next)
  return (
    <>
      {!readOnly && (
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { savePlan({ kind: 'task', title, day }); setTitle('') } }}>
          <label htmlFor="plan-title" className="sr-only">Task for next week</label>
          <input id="plan-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Something for next week" className={`${field} min-w-0 flex-[2_1_12rem]`} />
          <label htmlFor="plan-day" className="sr-only">Day</label>
          <select id="plan-day" value={day} onChange={(e) => setDay(e.target.value)} className={`${field} flex-[1_1_8rem]`}>
            {days.map((d) => <option key={d} value={d}>{parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</option>)}
          </select>
          <button aria-label="Add to next week" className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-ink shadow-soft"><Plus size={20} aria-hidden /></button>
        </form>
      )}
      <ol className="mt-3 space-y-1.5">
        {days.map((d) => {
          const items = Object.values(plans).filter((p) => p.day === d).sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999))
          return (
            <li key={d} className="flex min-h-12 items-start gap-3 rounded-2xl bg-white/70 px-3 py-2 shadow-[inset_1px_1px_0_#fff,0_2px_6px_-4px_rgb(46_36_25/0.4)]">
              <p className="w-16 shrink-0 pt-1 text-xs font-semibold uppercase text-ink-soft">{parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</p>
              {items.length ? <ul className="flex flex-wrap gap-1.5 text-sm">{items.map((p) => <li key={p.id} className={`rounded-lg px-2 py-1 ${p.kind === 'task' ? 'bg-[#fbecdc]' : 'bg-[#e6e8fb]'}`}>{p.start != null && <span className="num mr-1 text-ink-soft">{clock(p.start)}</span>}{p.title}</li>)}</ul>
                : <p className="pt-0.5 text-sm text-ink-soft/70">Free</p>}
            </li>
          )
        })}
      </ol>
      <Link to={`/app/calendar?day=${next}`} className="mt-3 inline-flex h-11 items-center gap-1.5 rounded-full px-3 font-semibold text-ink-soft hover:bg-paper-2"><CalendarDays size={17} aria-hidden /> Open next week in the calendar</Link>
    </>
  )
}

export default function ResetPage() {
  const today = useToday()
  const current = weekStart(today)
  const [params, setParams] = useSearchParams()
  const asked = params.get('week')
  const week = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && weekStart(asked) === asked && asked <= current ? asked : current
  const past = week !== current
  const resets = useStore((s) => s.resets)
  const { saveReset, applyMoves } = useStore()
  const row = resets[week]
  const s = useSummary(week)
  const readOnly = past || !!row?.done
  const step = row?.step ?? 0
  const [well, setWell] = useState(row?.well ?? '')
  const [next, setNext] = useState(row?.next ?? '')
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(s.open.map((p) => [p.id, row?.moved[p.id] ?? 'move'])))
  // changes from undo or another tab show here
  useEffect(() => { setWell(row?.well ?? ''); setNext(row?.next ?? '') }, [row?.well, row?.next, week])
  const go = (n: number) => {
    if (step === 1 && n === 2 && s.open.length) applyMoves(week, Object.fromEntries(s.open.map((p) => [p.id, choices[p.id] ?? 'move'])))
    saveReset(week, { step: n })
    document.getElementById('reset-h')?.focus()
  }
  const others = Object.values(resets).filter((r) => r.week !== week).sort((a, b) => b.week.localeCompare(a.week))

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="px-1">
        <h1 className="font-display text-4xl md:text-5xl">Weekly reset</h1>
        <p className="text-ink-soft">{range(week)}{past && <> · <button onClick={() => setParams({})} className="font-semibold text-ink underline underline-offset-2">Back to this week</button></>}</p>
      </header>

      <section aria-labelledby="reset-h" className="paper relative mx-auto max-w-3xl overflow-hidden rounded-[28px] p-5 pl-12 shadow-lift md:p-8 md:pl-20">
        {readOnly ? (
          <>
            <h2 id="reset-h" tabIndex={-1} className="font-serif text-3xl">{row?.done ? 'Your reset' : row ? 'This reset wasn\u2019t finished' : 'No reset this week'}</h2>
            {row?.done && <p className="text-sm text-ink-soft">Finished {new Date(row.done).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
            <h3 className="mt-5 font-serif text-xl">The week in numbers</h3>
            <Stats s={s} />
            {row?.well && <><h3 className="mt-5 font-serif text-xl">What went well</h3><p className="whitespace-pre-wrap">{row.well}</p></>}
            {row && Object.keys(row.moved).length > 0 && <><h3 className="mt-5 font-serif text-xl">What could wait</h3>
              <p className="text-ink-soft">{['move', 'keep', 'drop'].map((c) => [c, Object.values(row.moved).filter((x) => x === c).length] as const).filter(([, n]) => n).map(([c, n]) => `${n} ${c === 'move' ? 'moved to the next week' : c === 'keep' ? 'kept' : 'let go'}`).join(', ')}</p></>}
            {row?.next && <><h3 className="mt-5 font-serif text-xl">What was next</h3><p className="whitespace-pre-wrap">{row.next}</p></>}
            {!past && row?.done && <p className="mt-6 rounded-2xl bg-[#e9f3e1] p-4">All set for next week. See you on Sunday.</p>}
          </>
        ) : (
          <>
            <ol className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Steps">
              {STEPS.map((t, i) => (
                <li key={t} aria-current={i === step ? 'step' : undefined} className={`flex items-center gap-1.5 ${i === step ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
                  <span aria-hidden className={`grid size-6 place-items-center rounded-full text-xs ${i < step ? 'bg-[#6aa86f] text-white' : i === step ? 'bg-accent text-accent-ink' : 'bg-paper-2'}`}>{i < step ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
                  {t}{i < step && <span className="sr-only"> (done)</span>}
                </li>
              ))}
            </ol>
            <h2 id="reset-h" tabIndex={-1} className="font-serif text-3xl" style={{ outline: "none" }}>{STEPS[step]}</h2>
            {step === 0 && <>
              <p className="text-ink-soft">A look back at {range(week)}. Just what happened, no scores.</p>
              <Stats s={s} />
              <Question id="well" label="What went well, big or small?" hint="A walk, a good talk, a meal…" value={well} onChange={(v) => { setWell(v); saveReset(week, { well: v }) }} />
            </>}
            {step === 1 && <>
              <p className="text-ink-soft">{s.open.length ? 'These didn\u2019t get done, and that\u2019s okay. Choose what to carry into next week.' : 'Everything you meant to do is done or set aside.'}</p>
              <Leftovers open={s.open} choices={choices} setChoice={(id, c) => setChoices({ ...choices, [id]: c })} />
            </>}
            {step === 2 && <>
              <p className="text-ink-soft">What's coming, and what you'd like to make room for.</p>
              <NextUp week={week} />
              <Question id="next" label="What matters most next week?" hint="One or two things is plenty." value={next} onChange={(v) => { setNext(v); saveReset(week, { next: v }) }} />
            </>}
            {step === 3 && <>
              <p className="text-ink-soft">Next week at a glance. Add anything you want to remember.</p>
              <PlanWeek week={week} />
            </>}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {step > 0 && <button onClick={() => go(step - 1)} className="flex h-12 items-center gap-1.5 rounded-full border border-line px-4 font-semibold"><ArrowLeft size={18} aria-hidden /> Back</button>}
              {step < 3 ? <button onClick={() => go(step + 1)} className="flex h-12 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft">{step === 1 && s.open.length ? 'Save choices' : 'Next'} <ArrowRight size={18} aria-hidden /></button>
                : <button onClick={() => saveReset(week, { done: Date.now() })} className="flex h-12 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Check size={18} aria-hidden /> Finish</button>}
              <Link to="/app" className="ml-auto flex h-12 items-center rounded-full px-3 text-sm font-semibold text-ink-soft hover:bg-paper-2">Leave for now. It's saved.</Link>
            </div>
          </>
        )}
        {readOnly && !past && <PlanWeek week={week} readOnly />}
      </section>

      <section aria-labelledby="past-h" className="mx-auto max-w-3xl">
        <h2 id="past-h" className="px-1 font-serif text-2xl">Past resets</h2>
        {others.length ? (
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {others.map((r) => (
              <li key={r.week}>
                <button onClick={() => setParams(r.week === current ? {} : { week: r.week })} className="flex min-h-14 w-full items-center justify-between gap-2 rounded-2xl bg-card px-4 py-3 text-left shadow-soft hover:bg-paper-2/60">
                  <span><span className="block font-semibold">{range(r.week)}</span><span className="block truncate text-sm text-ink-soft">{r.well || (r.done ? 'Finished' : 'Not finished')}</span></span>
                  <ArrowRight size={18} aria-hidden className="shrink-0 text-ink-soft" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 px-1 text-ink-soft">Your past resets will gather here, one for each week.</p>}
      </section>
    </div>
  )
}
