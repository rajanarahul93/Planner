import { useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { ArrowDown, ArrowUp, Check, ChevronRight, ChevronsRight, Flag, Plus, Repeat2, StickyNote } from 'lucide-react'
import { Card } from '../cards/DayCards'
import { field } from '../cards/HabitDialog'
import { PlanDialog, type Draft } from '../calendar/PlanDialog'
import { addDays, parseDay, type DayKey } from '../lib/day'
import { useMedia, useToday } from '../lib/hooks'
import { taskFrom } from '../lib/capture'
import { clock, repeatLabel, taskSections, type Plan } from '../lib/plans'
import { count } from '../lib/text'
import { useStore } from '../store'

const short = (d: DayKey) => parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** When and how, in a few words: "Tomorrow · 3pm · Every week". */
function meta(p: Plan, today: DayKey, showDay: boolean, compact = false) {
  const bits: string[] = []
  if (showDay && p.day) bits.push(p.day === today ? 'Today' : p.day === addDays(today, 1) ? 'Tomorrow' : p.day < today ? (compact ? parseDay(p.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : `From ${short(p.day)}`) : short(p.day))
  if (p.start != null) bits.push(clock(p.start))
  return bits
}

/** One task: tick it, open it to edit, move it to tomorrow, and (in reorder mode) move it up or down. */
export function TaskRow({ p, showDay = true, onEdit, move, compact }: {
  p: Plan; showDay?: boolean; onEdit: (p: Plan) => void
  /** phones: one line per task, to keep Today short */
  compact?: boolean
  /** reorder mode: move within its section */
  move?: { up?: () => void; down?: () => void }
}) {
  const { togglePlan, taskTomorrow } = useStore()
  const today = useToday()
  const goal = useStore((s) => (p.goalId ? s.goals[p.goalId]?.title : undefined))
  const phone = useMedia('(max-width: 767px)')
  const bits = meta(p, today, showDay, compact && phone)
  const tomorrow = addDays(today, 1)
  // Alt + arrows reorders from the keyboard too
  const keys = (e: KeyboardEvent) => {
    if (!e.altKey) return
    if (e.key === 'ArrowUp' && move?.up) { e.preventDefault(); move.up() }
    if (e.key === 'ArrowDown' && move?.down) { e.preventDefault(); move.down() }
  }
  return (
    <li className={`flex items-center gap-1 rounded-2xl ${compact ? "min-h-11 md:min-h-12" : "min-h-12"} bg-white/55 pr-1 shadow-[inset_1px_1px_0_rgb(255_255_255/0.8)]`} data-task={p.id}>
      <button type="button" onClick={() => togglePlan(p.id)} aria-pressed={!!p.done} aria-label={`${p.title}: ${p.done ? 'done. Mark not done' : 'mark done'}`}
        className="grid size-11 shrink-0 place-items-center rounded-full">
        <span className={`grid size-6 place-items-center rounded-full border-2 transition-colors ${p.done ? 'border-[#5f8f4e] bg-[#5f8f4e] text-white' : 'border-[#b89a72] bg-white/70'}`}>
          {p.done && <Check size={15} strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <button type="button" onClick={() => onEdit(p)} onKeyDown={keys} className={`min-h-11 min-w-0 flex-1 text-left ${compact ? "max-md:flex max-md:items-center max-md:gap-2 md:py-1.5" : "py-1.5"}`} aria-label={`Edit ${p.title}${bits.length ? `, ${bits.join(', ')}` : ''}${p.repeat ? `, repeats ${repeatLabel(p.repeat)!.toLowerCase()}` : ''}${p.note ? ', has a note' : ''}`}>
        <span className={`block truncate font-medium leading-snug ${compact ? 'max-md:min-w-0 max-md:flex-1' : ''} ${p.done ? 'text-ink-soft line-through' : ''}`}>{p.title}</span>
        {(bits.length > 0 || p.repeat || p.note || goal) && (
          <span className={`flex items-center gap-x-2 text-xs text-ink-soft ${compact ? "max-md:shrink-0 md:flex-wrap" : "flex-wrap"}`} aria-hidden>
            {bits.length > 0 && <span className="num">{bits.join(' · ')}</span>}
            {p.repeat && <span className="inline-flex items-center gap-0.5"><Repeat2 size={12} /><span className={compact ? 'max-md:sr-only' : ''}>{repeatLabel(p.repeat)}</span></span>}
            {goal && <span className={`${compact ? 'max-md:hidden' : ''} inline-flex min-w-0 items-center gap-0.5`}><Flag size={11} /><span className="truncate">{goal}</span></span>}
            {p.note && <StickyNote size={12} />}
          </span>
        )}
      </button>
      {move ? (
        <>
          <button type="button" onClick={move.up} disabled={!move.up} aria-label={`Move ${p.title} up`} className="grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-white/70 disabled:opacity-30"><ArrowUp size={18} aria-hidden /></button>
          <button type="button" onClick={move.down} disabled={!move.down} aria-label={`Move ${p.title} down`} className="grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-white/70 disabled:opacity-30"><ArrowDown size={18} aria-hidden /></button>
        </>
      ) : !p.done && p.day !== tomorrow && (
        <button type="button" onClick={() => taskTomorrow(p.id)} aria-label={`Move ${p.title} to tomorrow`} title="Tomorrow" className="grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-white/70"><ChevronsRight size={18} aria-hidden /></button>
      )}
    </li>
  )
}

/** One-line add box: understands "tomorrow", "every month", "3pm". */
export function AddTask({ id, day, placeholder, compact }: { id: string; day?: DayKey; placeholder: string; compact?: boolean }) {
  const { savePlan } = useStore()
  const today = useToday()
  const [text, setText] = useState('')
  return (
    <form className="flex gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (!text.trim()) return
      const t = taskFrom(text, today, day)
      savePlan({ kind: 'task', ...t, ...(t.start != null ? {} : { start: undefined, end: undefined }) })
      setText('')
    }}>
      <label htmlFor={id} className="sr-only">Add a task</label>
      <input id={id} className={`${field} min-w-0 flex-1 bg-white/70 ${compact ? 'max-md:h-11' : ''}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={placeholder} enterKeyHint="done" autoComplete="off" />
      <button aria-label="Add task" className={`grid shrink-0 ${compact ? "size-11 md:size-12" : "size-12"} place-items-center rounded-full bg-accent text-accent-ink shadow-soft`}><Plus size={20} aria-hidden /></button>
    </form>
  )
}

export function useTaskEditor() {
  const [editing, setEditing] = useState<Draft | null>(null)
  return { edit: (p: Plan) => setEditing(p), dialog: editing && <PlanDialog key={editing.id ?? 'new'} draft={editing} onClose={() => setEditing(null)} /> }
}

/** Today's card: what's from earlier, what's today, then a few without a date. */
export function TodoCard() {
  const plans = useStore((s) => s.plans)
  const today = useToday()
  const s = taskSections(plans, today)
  const { edit, dialog } = useTaskEditor()
  const list = [...s.overdue, ...s.today, ...s.none.slice(0, 3)]
  const left = s.overdue.length + s.today.length
  return (
    <Card id="todo-h" tint="todo" title="To-do" className="max-md:p-3"
      sub={<span className="max-md:sr-only">{left ? `${count(left, 'thing')} for today` : s.done.some((p) => p.day === today) ? 'All done for today' : 'Nothing due today'}</span>}
      action={<Link to="/app/tasks" className="flex min-h-11 items-center gap-0.5 rounded-full px-3 max-md:-my-1.5 text-sm font-semibold text-ink-soft hover:bg-white/50">See all <ChevronRight size={16} aria-hidden /></Link>}>
      {list.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 md:mt-3 md:space-y-1.5" aria-label="Tasks">
          {list.map((p) => <TaskRow key={p.id} p={p} onEdit={edit} showDay={p.day !== today} compact />)}
        </ul>
      )}
      <div className="mt-1.5 md:mt-3"><AddTask id="todo-add" compact day={today} placeholder={list.length ? 'Add a task for today' : 'Nothing yet. Add a task for today'} /></div>
      {dialog}
    </Card>
  )
}
