import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { CalendarCheck, CalendarPlus, Check, Flag, Pencil, Plus, Trash2, X } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { parseDay } from '../lib/day'
import { useToday } from '../lib/hooks'
import { goalProgress, type Goal, type GoalStep } from '../lib/plans'
import { sortedVision } from '../vision/Vision'
import { useStore } from '../store'
import { count } from '../lib/text'

const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000)
const shortDate = (d: string) => parseDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function GoalDialog({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const saveGoal = useStore((s) => s.saveGoal)
  const vision = useStore((s) => s.vision)
  const goals = useStore((s) => s.goals)
  const [title, setTitle] = useState(goal?.title ?? '')
  const [target, setTarget] = useState(goal?.target ?? '')
  const [visionId, setVisionId] = useState(goal?.visionId ?? '')
  const [steps, setSteps] = useState<GoalStep[]>(goal?.steps.length ? goal.steps : [{ id: crypto.randomUUID(), text: '', done: false }])
  // a polaroid follows one goal at most
  const free = sortedVision(vision).filter((v) => v.id === goal?.visionId || !Object.values(goals).some((g) => g.visionId === v.id))
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saveGoal({ id: goal?.id, title, target: target || undefined, visionId: visionId || undefined, steps })) e.currentTarget.closest('dialog')?.close()
  }
  return (
    <Modal title={goal ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="mb-1 block text-sm font-semibold">Goal</span>
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required autoFocus placeholder="e.g. Run a 10K" /></label>
        <label className="block"><span className="mb-1 block text-sm font-semibold">Target date <span className="font-normal text-ink-soft">(optional)</span></span>
          <input type="date" className={field} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Small steps</legend>
          <ol className="space-y-2">
            {steps.map((s, i) => (
              <li key={s.id} className="flex items-center gap-2">
                <span aria-hidden className="w-5 text-right text-sm text-ink-soft">{i + 1}.</span>
                <label htmlFor={`step-${s.id}`} className="sr-only">Step {i + 1}</label>
                <input id={`step-${s.id}`} className={field} value={s.text} maxLength={120} placeholder={i === 0 ? 'e.g. Buy running shoes' : 'Another step'}
                  onChange={(e) => setSteps(steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)))} />
                <button type="button" onClick={() => setSteps(steps.filter((x) => x.id !== s.id))} aria-label={`Remove step ${i + 1}`} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-paper-2"><X size={17} aria-hidden /></button>
              </li>
            ))}
          </ol>
          {steps.length < 30 && <button type="button" onClick={() => setSteps([...steps, { id: crypto.randomUUID(), text: '', done: false }])} className="mt-2 flex h-11 items-center gap-1.5 rounded-full px-3 font-semibold text-ink-soft hover:bg-paper-2"><Plus size={17} aria-hidden /> Add a step</button>}
        </fieldset>
        {free.length > 0 && (
          <label className="block"><span className="mb-1 block text-sm font-semibold">Show on the vision board <span className="font-normal text-ink-soft">(optional)</span></span>
            <select className={field} value={visionId} onChange={(e) => setVisionId(e.target.value)}>
              <option value="">Not linked</option>
              {free.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            </select>
            <span className="mt-1 block text-xs text-ink-soft">The polaroid's progress then follows this goal's steps.</span>
          </label>
        )}
        <button className="h-12 w-full rounded-full bg-accent font-semibold text-accent-ink shadow-soft">{goal ? 'Save' : 'Add goal'}</button>
      </form>
    </Modal>
  )
}

function GoalCard({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const { toggleStep, stepToCalendar, saveGoal, deleteGoal } = useStore()
  const plans = useStore((s) => s.plans)
  const polaroid = useStore((s) => (g.visionId ? s.vision[g.visionId] : undefined))
  const today = useToday()
  const [adding, setAdding] = useState('')
  const pct = goalProgress(g)
  const left = g.target ? daysBetween(today, g.target) : null
  const done = g.steps.length > 0 && g.steps.every((s) => s.done)
  return (
    <li className="rounded-[24px] bg-card p-5 shadow-soft">
      <div className="flex items-start gap-3">
        <div className="relative grid size-14 shrink-0 place-items-center" role="img" aria-label={`${pct}% done`}>
          <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="20" cy="20" r="16" fill="none" stroke="rgb(46 36 25 / 0.08)" strokeWidth="5" />
            <circle cx="20" cy="20" r="16" fill="none" stroke={done ? '#6aa86f' : '#d98a4e'} strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray={`${pct} 100`} className="transition-[stroke-dasharray] duration-500 motion-reduce:transition-none" />
          </svg>
          <span className="num text-[13px] font-semibold" aria-hidden>{pct}%</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-2xl leading-tight">{g.title}</h2>
          <p className="text-sm text-ink-soft">
            {done ? 'Every step done. Well done.' : `${g.steps.filter((s) => s.done).length} of ${count(g.steps.length, 'step')}`}
            {g.target && <> · {left! > 0 ? `by ${shortDate(g.target)}, ${count(left!, 'day')} to go` : left === 0 ? 'target is today' : `target was ${shortDate(g.target)}`}</>}
          </p>
          {polaroid && <p className="mt-0.5 text-sm text-ink-soft">On the vision board as <Link to="/app/vision" className="font-semibold text-ink underline decoration-line underline-offset-2">{polaroid.title}</Link></p>}
        </div>
        <button onClick={onEdit} aria-label={`Edit ${g.title}`} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-paper-2"><Pencil size={17} aria-hidden /></button>
        <button onClick={() => deleteGoal(g.id)} aria-label={`Delete ${g.title}`} className="grid size-11 shrink-0 place-items-center rounded-full text-[#8f3b22] hover:bg-paper-2"><Trash2 size={17} aria-hidden /></button>
      </div>
      <ul className="mt-3 space-y-1">
        {g.steps.map((s) => {
          const plan = s.planId ? plans[s.planId] : undefined
          return (
            <li key={s.id} className="flex items-center gap-1 rounded-2xl pr-1 hover:bg-paper-2/50">
              <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 pl-2">
                <input type="checkbox" checked={s.done} onChange={() => toggleStep(g.id, s.id)} className="peer sr-only" />
                <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-lg border-2 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus ${s.done ? 'border-[#6aa86f] bg-[#6aa86f] text-white' : 'border-[#cdbb9c] bg-white'}`}>{s.done && <Check size={14} strokeWidth={3} />}</span>
                <span className={s.done ? 'text-ink-soft line-through' : ''}>{s.text}</span>
              </label>
              {plan ? (
                <Link to={plan.day && plan.start != null ? `/app/calendar?day=${plan.day}` : '/app/tasks'} className="flex h-11 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-ink-soft hover:bg-white/70" aria-label={`${s.text} is on your to-do list${plan.day ? `, ${shortDate(plan.day)}` : ''}. Open ${plan.day && plan.start != null ? 'the calendar' : 'To-do'}`}>
                  <CalendarCheck size={16} aria-hidden /> {plan.day ? parseDay(plan.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'In To-do'}
                </Link>
              ) : !s.done && (
                <button onClick={() => stepToCalendar(g.id, s.id)} aria-label={`Send ${s.text} to the calendar as a task`} title="Send to the calendar" className="grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-white/70"><CalendarPlus size={17} aria-hidden /></button>
              )}
            </li>
          )
        })}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { saveGoal({ id: g.id, title: g.title, steps: [...g.steps, { id: crypto.randomUUID(), text: adding, done: false }] }); setAdding('') } }}>
        <label htmlFor={`add-${g.id}`} className="sr-only">Add a step to {g.title}</label>
        <input id={`add-${g.id}`} value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={120} placeholder="Add a small step" className={`${field} h-11 min-w-0 flex-1`} />
        <button aria-label="Add step" disabled={!adding.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-paper-2 disabled:opacity-40"><Plus size={18} aria-hidden /></button>
      </form>
    </li>
  )
}

export default function GoalsPage() {
  const goals = useStore((s) => s.goals)
  const [editing, setEditing] = useState<Goal | 'new' | null>(null)
  const list = Object.values(goals).sort((a, b) => {
    const da = goalProgress(a) === 100, dbb = goalProgress(b) === 100
    return Number(da) - Number(dbb) || (a.target ?? '9').localeCompare(b.target ?? '9') || a.order - b.order
  })
  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Goals</h1>
          <p className="text-ink-soft">{list.length ? 'Big things, in small steps' : 'Something you\u2019d like to get to'}</p>
        </div>
        <button onClick={() => setEditing('new')} className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> New goal</button>
      </header>
      {list.length ? (
        <ul className="grid gap-4 md:grid-cols-2 md:items-start md:gap-6">{list.map((g) => <GoalCard key={g.id} g={g} onEdit={() => setEditing(g)} />)}</ul>
      ) : (
        <section className="grid place-items-center rounded-[28px] bg-card px-6 py-14 text-center shadow-soft">
          <Flag size={36} aria-hidden className="text-accent" />
          <h2 className="mt-3 font-serif text-3xl">No goals yet</h2>
          <p className="mt-1 max-w-sm text-ink-soft">Pick one thing you'd like to do, then break it into small steps. Each step can go on your calendar.</p>
          <button onClick={() => setEditing('new')} className="mt-5 flex h-12 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Add your first goal</button>
        </section>
      )}
      {editing && <GoalDialog key={editing === 'new' ? 'new' : editing.id} goal={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
