import { useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { clock, DAY_MIN, REPEATS, type Plan, type Repeat } from '../lib/plans'
import { useStore } from '../store'

const hhmm = (min: number) => `${String(Math.floor((min % DAY_MIN) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const fromHHMM = (s: string) => { const [h, m] = s.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null }

/** Add or edit an event or a task. Used by the calendar and the To-do list. */
export type Draft = Partial<Plan> & { kind: Plan['kind'] }

export function PlanDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { savePlan, deletePlan, placePlan } = useStore()
  const [kind, setKind] = useState(draft.kind)
  const [title, setTitle] = useState(draft.title ?? '')
  const [day, setDay] = useState(draft.day ?? '')
  const [timed, setTimed] = useState(draft.start != null || draft.kind === 'event')
  const [start, setStart] = useState(hhmm(draft.start ?? 9 * 60))
  const [end, setEnd] = useState(hhmm(draft.end ?? (draft.start ?? 9 * 60) + 60))
  const [done, setDone] = useState(!!draft.done)
  const [note, setNote] = useState(draft.note ?? '')
  const [repeat, setRepeat] = useState<Repeat | ''>(draft.repeat ?? '')
  const [error, setError] = useState('')
  const s = fromHHMM(start), e0 = fromHHMM(end)
  const e = s != null && e0 != null ? (e0 <= s ? e0 + DAY_MIN : e0) : null // an end before the start means the next day
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const needsTime = kind === 'event' || timed
    if (needsTime && !day) return setError('Pick a day')
    if (needsTime && (s == null || e == null)) return setError('Pick a start and end time')
    const id = savePlan({ ...(draft.id ? { id: draft.id } : {}), kind, title, done: kind === 'task' ? done : undefined, day: day || undefined, note, repeat: kind === 'task' && repeat ? repeat : undefined, ...(needsTime ? { start: s!, end: e! } : { start: undefined, end: undefined }) })
    if (!id) return setError('Events need a day and a time')
    ev.currentTarget.closest('dialog')?.close()
  }
  return (
    <Modal title={draft.id ? (kind === 'event' ? 'Edit event' : 'Edit task') : kind === 'event' ? 'New event' : 'New task'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset>
          <legend className="sr-only">Kind</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['event', 'task'] as const).map((k) => (
              <label key={k} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border text-sm font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${kind === k ? 'border-accent bg-accent/10' : 'border-line text-ink-soft'}`}>
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />{k === 'event' ? 'Event' : 'Task'}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block"><span className="mb-1 block text-sm font-semibold">Title</span>
          <input className={field} value={title} onChange={(x) => setTitle(x.target.value)} maxLength={80} autoFocus required /></label>
        <label className="block"><span className="mb-1 block text-sm font-semibold">Day{kind === 'task' && <span className="font-normal text-ink-soft"> (optional)</span>}</span>
          <input type="date" className={field} value={day} onChange={(x) => setDay(x.target.value)} /></label>
        {kind === 'task' && (
          <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" className="size-5 accent-[#b0532f]" checked={timed} onChange={(x) => setTimed(x.target.checked)} /> Give it a time on the calendar</label>
        )}
        {(kind === 'event' || timed) && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="mb-1 block text-sm font-semibold">Starts</span><input type="time" step={900} className={field} value={start} onChange={(x) => setStart(x.target.value)} /></label>
            <label className="block"><span className="mb-1 block text-sm font-semibold">Ends</span><input type="time" step={900} className={field} value={end} onChange={(x) => setEnd(x.target.value)} /></label>
            {e != null && e > DAY_MIN && <p className="col-span-2 text-sm text-ink-soft">Ends the next day, at {clock(e)}.</p>}
          </div>
        )}
        {kind === 'task' && (
          <label className="block"><span className="mb-1 block text-sm font-semibold">Repeat</span>
            <select className={field} value={repeat} onChange={(x) => setRepeat(x.target.value as Repeat | '')}>
              <option value="">Doesn't repeat</option>
              {REPEATS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
            </select>
            {repeat && <span className="mt-1 block text-sm text-ink-soft">Ticking it makes the next one.</span>}
          </label>
        )}
        <label className="block"><span className="mb-1 block text-sm font-semibold">Note <span className="font-normal text-ink-soft">(optional)</span></span>
          <textarea className={`${field} h-auto min-h-20 py-3`} rows={2} value={note} onChange={(x) => setNote(x.target.value)} maxLength={500} /></label>
        {kind === 'task' && draft.id && <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" className="size-5 accent-[#b0532f]" checked={done} onChange={(x) => setDone(x.target.checked)} /> Done</label>}
        <p role="alert" className="text-sm font-semibold text-[#8f3b22]">{error}</p>
        <div className="flex flex-wrap gap-2">
          <button className="h-12 flex-1 rounded-full bg-accent font-semibold text-accent-ink shadow-soft">Save</button>
          {draft.id && draft.kind === 'task' && draft.start != null && (
            <button type="button" onClick={(x) => { placePlan(draft.id!, draft.day!, null); x.currentTarget.closest('dialog')?.close() }} className="h-12 rounded-full border border-line px-4 font-semibold">Back to tray</button>
          )}
          {draft.id && <button type="button" onClick={(x) => { deletePlan(draft.id!); x.currentTarget.closest('dialog')?.close() }} className="flex h-12 items-center gap-1.5 rounded-full border border-line px-4 font-semibold text-[#8f3b22]"><Trash2 size={16} aria-hidden /> Delete</button>}
        </div>
      </form>
    </Modal>
  )
}
