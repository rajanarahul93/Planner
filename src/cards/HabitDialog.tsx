import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, GripVertical, Pencil, X } from 'lucide-react'
import { dayKey } from '../lib/day'
import { entryId, HABIT_COLORS, type Habit, type HabitType } from '../lib/habits'
import { useStore } from '../store'
import { HABIT_ICONS, iconFor } from '../ui/icons'

/** Native <dialog>: focus trap, Esc to close and inert background for free. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-labelledby="dlg-title"
      className="m-auto w-[min(92vw,30rem)] rounded-[28px] bg-card p-0 text-ink shadow-lift backdrop:bg-ink/30 backdrop:backdrop-blur-sm">
      <div className="p-5 md:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="dlg-title" className="font-serif text-3xl">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-paper-2"><X size={18} aria-hidden /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

const TYPES: { t: HabitType; label: string; hint: string }[] = [
  { t: 'check', label: 'Yes / no', hint: 'Done or not' },
  { t: 'count', label: 'Count', hint: 'e.g. 8 glasses' },
  { t: 'timer', label: 'Timed', hint: 'e.g. 10 minutes' },
]
export const field = 'h-12 w-full rounded-2xl border border-line bg-paper px-3 text-ink placeholder:text-ink-soft/70'

export function HabitDialog({ habit, onClose }: { habit?: Habit; onClose: () => void }) {
  const save = useStore((s) => s.saveHabit)
  const setArchived = useStore((s) => s.setArchived)
  const [name, setName] = useState(habit?.name ?? '')
  const [type, setType] = useState<HabitType>(habit?.type ?? 'check')
  const [target, setTarget] = useState(String(habit && habit.type !== 'check' ? habit.target : 8))
  const [unit, setUnit] = useState(habit?.unit ?? '')
  const [icon, setIcon] = useState(habit?.icon ?? 'leaf')
  const [color, setColor] = useState(habit?.color ?? 'sage')
  const setToday = useStore((s) => s.setToday)
  const todayValue = useStore((s) => (habit ? s.entries[entryId(habit.id, dayKey())]?.value ?? 0 : 0))
  const [fix, setFix] = useState(String(habit?.type === 'timer' ? Math.round(todayValue / 60) : todayValue))
  const close = (e?: Element | null) => (e ?? document.querySelector('dialog[open]'))?.closest('dialog')?.close()

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const n = Math.round(Number(target))
    save({
      id: habit?.id, name: name.trim(), type, icon, color,
      target: type === 'check' ? 1 : Math.min(999, Math.max(1, Number.isFinite(n) ? n : 1)),
      unit: type === 'count' ? unit.trim() || undefined : undefined,
    })
    close(e.currentTarget)
  }

  return (
    <Modal title={habit ? 'Edit habit' : 'New habit'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold">Name</span>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoFocus placeholder="e.g. Walk outside" />
        </label>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Type</legend>
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map((x) => (
              <label key={x.t} className={`cursor-pointer rounded-2xl border px-3 py-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[var(--focus)] ${type === x.t ? 'border-ink bg-paper-2' : 'border-line'}`}>
                <input type="radio" name="type" className="sr-only" checked={type === x.t} onChange={() => setType(x.t)} />
                <span className="block text-sm font-semibold">{x.label}</span>
                <span className="block text-xs text-ink-soft">{x.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {type !== 'check' && (
          <div className="flex gap-3">
            <label className="block w-28">
              <span className="mb-1 block text-sm font-semibold">{type === 'timer' ? 'Minutes' : 'Goal'}</span>
              <input className={field} type="number" inputMode="numeric" min={1} max={999} required value={target} onChange={(e) => setTarget(e.target.value)} />
            </label>
            {type === 'count' && (
              <label className="block flex-1">
                <span className="mb-1 block text-sm font-semibold">Unit <span className="font-normal text-ink-soft">(optional)</span></span>
                <input className={field} value={unit} maxLength={16} onChange={(e) => setUnit(e.target.value)} placeholder="glasses, pages…" />
              </label>
            )}
          </div>
        )}
        {habit && habit.type !== 'check' && habit.type === type && (
          <div className="rounded-2xl bg-paper-2/60 p-3">
            <label htmlFor="fix-today" className="block text-sm font-semibold">Today so far {habit.type === 'timer' ? '(minutes)' : habit.unit ? `(${habit.unit})` : ''}</label>
            <p className="text-xs text-ink-soft">{habit.role === 'read' ? 'Correct a mistake here. Your current book moves by the same number of pages.' : 'Correct a mistake here, up or down.'}</p>
            <div className="mt-2 flex gap-2">
              <input id="fix-today" className={`${field} w-28`} type="number" inputMode="numeric" min={0} max={habit.type === 'timer' ? 1440 : 99999} value={fix} onChange={(e) => setFix(e.target.value)} />
              <button type="button" onClick={() => setToday(habit.id, Number(fix))} disabled={fix === '' || Number(fix) < 0 || Number(fix) === (habit.type === 'timer' ? Math.round(todayValue / 60) : todayValue)}
                className="h-12 rounded-full border border-line px-4 font-semibold disabled:opacity-40">Set today</button>
            </div>
          </div>
        )}
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Icon</legend>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(HABIT_ICONS).map(([k, { Icon, label }]) => (
              <label key={k} title={label} className={`grid size-10 cursor-pointer place-items-center rounded-xl border has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[var(--focus)] ${icon === k ? 'border-ink bg-paper-2' : 'border-transparent'}`}>
                <input type="radio" name="icon" className="sr-only" checked={icon === k} onChange={() => setIcon(k)} aria-label={label} />
                <Icon size={19} aria-hidden />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Colour</legend>
          <div className="flex gap-2">
            {Object.entries(HABIT_COLORS).map(([k, c]) => (
              <label key={k} title={k} className={`size-9 cursor-pointer rounded-full border-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-[var(--focus)] ${color === k ? 'border-ink' : 'border-transparent'}`} style={{ background: c.fill }}>
                <input type="radio" name="color" className="sr-only" checked={color === k} onChange={() => setColor(k)} aria-label={k} />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex items-center justify-between gap-2 pt-2">
          {habit ? (
            <button type="button" onClick={(e) => { setArchived(habit.id, true); close(e.currentTarget) }} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-paper-2">
              <Archive size={16} aria-hidden /> Archive
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={(e) => close(e.currentTarget)} className="rounded-full px-4 py-2 font-semibold hover:bg-paper-2">Cancel</button>
            <button type="submit" className="rounded-full bg-accent px-5 py-2 font-semibold text-accent-ink shadow-soft">{habit ? 'Save' : 'Add habit'}</button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

function Row({ h, i, n, move, onEdit, onDrop }: { h: Habit; i: number; n: number; move: (i: number, d: number) => void; onEdit: () => void; onDrop: () => void }) {
  const controls = useDragControls()
  const setArchived = useStore((s) => s.setArchived)
  const Icon = iconFor(h.icon)
  const btn = 'grid size-8 shrink-0 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-30 sm:size-9'
  return (
    <Reorder.Item value={h.id} dragListener={false} dragControls={controls} onDragEnd={onDrop}
      className="flex items-center gap-1 rounded-2xl bg-paper px-2 py-1.5">
      <span onPointerDown={(e) => controls.start(e)} className="grid size-8 shrink-0 cursor-grab touch-none place-items-center text-ink-soft" aria-hidden><GripVertical size={18} /></span>
      <span className="grid size-8 place-items-center rounded-xl max-sm:hidden" style={{ background: HABIT_COLORS[h.color]?.tint }}><Icon size={16} aria-hidden /></span>
      <span className="ml-1 flex-1 truncate font-semibold">{h.name}</span>
      <button type="button" className={btn} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${h.name} up`}><ArrowUp size={16} aria-hidden /></button>
      <button type="button" className={btn} disabled={i === n - 1} onClick={() => move(i, 1)} aria-label={`Move ${h.name} down`}><ArrowDown size={16} aria-hidden /></button>
      <button type="button" className={btn} onClick={onEdit} aria-label={`Edit ${h.name}`}><Pencil size={15} aria-hidden /></button>
      <button type="button" className={btn} onClick={() => setArchived(h.id, true)} aria-label={`Archive ${h.name}`}><Archive size={15} aria-hidden /></button>
    </Reorder.Item>
  )
}

export function ManageDialog({ onClose, onEdit }: { onClose: () => void; onEdit: (h: Habit) => void }) {
  const habits = useStore((s) => s.habits)
  const reorder = useStore((s) => s.reorder)
  const setArchived = useStore((s) => s.setArchived)
  const active = habits.filter((h) => !h.archived)
  const archived = habits.filter((h) => h.archived)
  const [order, setOrder] = useState(active.map((h) => h.id))
  // keep local order in step when habits are archived/restored from here
  useEffect(() => { setOrder((o) => [...o.filter((id) => active.some((h) => h.id === id)), ...active.map((h) => h.id).filter((id) => !o.includes(id))]) }, [habits]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (ids: string[]) => reorder([...ids, ...archived.map((h) => h.id)])
  const move = (i: number, d: number) => {
    const next = [...order]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    setOrder(next)
    commit(next)
  }
  const byId = new Map(habits.map((h) => [h.id, h]))

  return (
    <Modal title="Arrange habits" onClose={onClose}>
      {active.length === 0 && <p className="text-ink-soft">No active habits.</p>}
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className="space-y-1.5">
        {order.map((id, i) => byId.get(id) && (
          <Row key={id} h={byId.get(id)!} i={i} n={order.length} move={move} onEdit={() => onEdit(byId.get(id)!)} onDrop={() => commit(order)} />
        ))}
      </Reorder.Group>
      {archived.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-sm font-semibold text-ink-soft">Archived</h3>
          <ul className="space-y-1.5">
            {archived.map((h) => (
              <li key={h.id} className="flex items-center gap-2 rounded-2xl px-3 py-1.5 text-ink-soft">
                <span className="flex-1 truncate">{h.name}</span>
                <button type="button" onClick={() => setArchived(h.id, false)} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold hover:bg-paper-2">
                  <ArchiveRestore size={15} aria-hidden /> Restore
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  )
}
