import { useState } from 'react'
import { ChevronDown, ListOrdered } from 'lucide-react'
import { useToday } from '../lib/hooks'
import { taskSections, type Plan } from '../lib/plans'
import { count } from '../lib/text'
import { useStore } from '../store'
import { AddTask, TaskRow, useTaskEditor } from './Tasks'

function Section({ id, title, hint, tasks, reorder, onEdit, showDay = true }: { id: string; title: string; hint?: string; tasks: Plan[]; reorder: boolean; onEdit: (p: Plan) => void; showDay?: boolean }) {
  const reorderTasks = useStore((s) => s.reorderTasks)
  if (!tasks.length) return null
  const swap = (i: number, j: number) => { const ids = tasks.map((p) => p.id); [ids[i], ids[j]] = [ids[j], ids[i]]; reorderTasks(ids) }
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="px-1 font-serif text-2xl">{title} <span className="num text-base text-ink-soft">{tasks.length}</span></h2>
      {hint && <p className="px-1 text-sm text-ink-soft">{hint}</p>}
      <ul className="mt-2 space-y-1.5">
        {tasks.map((p, i) => (
          <TaskRow key={p.id} p={p} onEdit={onEdit} showDay={showDay}
            move={reorder ? { up: i > 0 ? () => swap(i, i - 1) : undefined, down: i < tasks.length - 1 ? () => swap(i, i + 1) : undefined } : undefined} />
        ))}
      </ul>
    </section>
  )
}

export default function TasksPage() {
  const plans = useStore((s) => s.plans)
  const today = useToday()
  const s = taskSections(plans, today)
  const { edit, dialog } = useTaskEditor()
  const [reorder, setReorder] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const open = s.overdue.length + s.today.length + s.upcoming.length + s.none.length
  return (
    <div className="mx-auto max-w-3xl space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">To-do</h1>
          <p className="text-ink-soft">{open ? `${count(open, 'task')} to do` : 'All clear.'}</p>
        </div>
        {open > 1 && (
          <button onClick={() => setReorder((r) => !r)} aria-pressed={reorder} className={`flex h-11 items-center gap-2 rounded-full border px-4 font-semibold ${reorder ? 'border-transparent bg-ink text-paper' : 'border-line text-ink-soft hover:bg-paper-2'}`}>
            <ListOrdered size={18} aria-hidden /> {reorder ? 'Done reordering' : 'Reorder'}
          </button>
        )}
      </header>

      <div className="rounded-[28px] bg-card p-4 shadow-soft md:p-6">
        <AddTask id="tasks-add" placeholder="Add a task" />
        <p className="mt-2 px-1 text-xs text-ink-soft">Say when or how often, like "call bank tomorrow" or "pay rent every month".</p>
      </div>

      <div className="space-y-6 rounded-[28px] bg-card p-4 shadow-soft md:p-6">
        {!open && <p className="rounded-2xl border-2 border-dashed border-line p-5 text-ink-soft">Nothing to do. Add something above, or type it into quick capture on Today.</p>}
        <Section id="t-over" title="From earlier" hint="No rush. Do it, move it to tomorrow, or let it go." tasks={s.overdue} reorder={reorder} onEdit={edit} />
        <Section id="t-today" title="Today" tasks={s.today} reorder={reorder} onEdit={edit} showDay={false} />
        <Section id="t-next" title="Upcoming" tasks={s.upcoming} reorder={false} onEdit={edit} />
        <Section id="t-none" title="No date" tasks={s.none} reorder={reorder} onEdit={edit} />
        {s.done.length > 0 && (
          <section aria-labelledby="t-done">
            <h2 id="t-done">
              <button onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="flex min-h-11 items-center gap-2 px-1 font-serif text-2xl">
                Done <span className="num text-base text-ink-soft">{s.done.length}</span>
                <ChevronDown size={20} aria-hidden className={`transition-transform ${showDone ? 'rotate-180' : ''}`} />
              </button>
            </h2>
            {showDone && <ul className="mt-2 space-y-1.5">{s.done.slice(0, 100).map((p) => <TaskRow key={p.id} p={p} onEdit={edit} />)}</ul>}
          </section>
        )}
      </div>
      {dialog}
    </div>
  )
}
