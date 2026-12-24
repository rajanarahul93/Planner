import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarPlus, Check, ChevronLeft, ChevronRight, ListTodo, Plus, Trash2 } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { addDays, parseDay, type DayKey } from '../lib/day'
import { useMedia, useNow, useToday } from '../lib/hooks'
import { blocksFor, clock, DAY_MIN, layoutDay, SLOT, weekStart, type Block, type Plan } from '../lib/plans'
import { useStore } from '../store'

const HOUR = 48 // px per hour
const PX = HOUR / 60
const snap = (min: number) => Math.round(min / SLOT) * SLOT
const hhmm = (min: number) => `${String(Math.floor((min % DAY_MIN) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const fromHHMM = (s: string) => { const [h, m] = s.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null }
const longDay = (d: DayKey) => parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

type Draft = Partial<Plan> & { kind: Plan['kind'] }

function PlanDialog({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { savePlan, deletePlan, placePlan } = useStore()
  const [kind, setKind] = useState(draft.kind)
  const [title, setTitle] = useState(draft.title ?? '')
  const [day, setDay] = useState(draft.day ?? '')
  const [timed, setTimed] = useState(draft.start != null || draft.kind === 'event')
  const [start, setStart] = useState(hhmm(draft.start ?? 9 * 60))
  const [end, setEnd] = useState(hhmm(draft.end ?? (draft.start ?? 9 * 60) + 60))
  const [done, setDone] = useState(!!draft.done)
  const [error, setError] = useState('')
  const s = fromHHMM(start), e0 = fromHHMM(end)
  const e = s != null && e0 != null ? (e0 <= s ? e0 + DAY_MIN : e0) : null // an end before the start means the next day
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const needsTime = kind === 'event' || timed
    if (needsTime && !day) return setError('Pick a day')
    if (needsTime && (s == null || e == null)) return setError('Pick a start and end time')
    const id = savePlan({ ...(draft.id ? { id: draft.id } : {}), kind, title, done: kind === 'task' ? done : undefined, day: day || undefined, ...(needsTime ? { start: s!, end: e! } : { start: undefined, end: undefined }) })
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

/** One event or scheduled task in a day column. Drag to move, the bottom edge to resize; arrows do the same from the keyboard. */
function BlockView({ b, day, lay, placed, onOpen, onPointerDown }: {
  b: Block; day: DayKey; lay: { col: number; cols: number }; placed: boolean
  onOpen: () => void; onPointerDown: (e: PointerEvent<HTMLDivElement>, mode: 'move' | 'resize') => void
}) {
  const { placePlan, deletePlan, togglePlan } = useStore()
  const p = b.plan
  const len = (p.end ?? 0) - (p.start ?? 0)
  const task = p.kind === 'task'
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const s = p.start!, en = p.end!
    const act: Record<string, () => void> = {
      ArrowUp: () => (e.shiftKey ? placePlan(p.id, p.day!, s, en - SLOT) : placePlan(p.id, p.day!, s - SLOT)),
      ArrowDown: () => (e.shiftKey ? placePlan(p.id, p.day!, s, en + SLOT) : placePlan(p.id, p.day!, s + SLOT)),
      ArrowLeft: () => placePlan(p.id, addDays(p.day!, -1), s),
      ArrowRight: () => placePlan(p.id, addDays(p.day!, 1), s),
      Enter: onOpen, ' ': onOpen,
      Delete: () => deletePlan(p.id), Backspace: () => deletePlan(p.id),
    }
    if (!act[e.key]) return
    e.preventDefault(); act[e.key]()
    // moving a day remounts the block in another column, so focus follows it there
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-block="${p.id}"]:not([data-cont]) [role=button]`)?.focus())
  }
  const h = Math.max(18, (b.end - b.start) * PX)
  const small = h < 40
  return (
    <div data-block={p.id} data-day={day} data-cont={b.cont || undefined} className={`absolute px-[2px] ${placed && !reduced() ? 'snap-in' : ''}`}
      style={{ top: b.start * PX, height: h, left: `${(lay.col / lay.cols) * 100}%`, width: `${100 / lay.cols}%` }}>
      <div role="button" tabIndex={0} onKeyDown={key} onClick={onOpen} onPointerDown={(e) => onPointerDown(e, 'move')}
        aria-label={`${p.title}, ${task ? (p.done ? 'task, done' : 'task') : 'event'}, ${longDay(p.day!)}, ${clock(p.start!)} to ${clock(p.end!)}${p.end! > DAY_MIN ? ' the next day' : ''}${b.cont ? ', continued from the day before' : ''}`}
        aria-describedby="cal-keys"
        className={`group relative flex size-full cursor-grab touch-pan-y flex-col overflow-hidden rounded-[10px] px-2 text-left text-[12px] leading-tight active:cursor-grabbing ${small ? 'justify-center' : 'pt-1'} ${task ? 'text-[#5b3418]' : 'text-[#2c2f55]'} ${p.done ? 'opacity-60' : ''}`}
        style={{
          background: task ? 'linear-gradient(160deg, #fde7d2, #f6cfac)' : 'linear-gradient(160deg, #e6e8fb, #cdd2f4)',
          boxShadow: `inset 1px 1px 0 rgb(255 255 255 / 0.8), inset 3px 0 0 ${task ? '#d48a52' : '#7d84d4'}, 0 4px 10px -5px rgb(46 36 25 / 0.45)`,
        }}>
        <span className={`truncate font-semibold ${task ? 'pl-5' : ''} ${p.done ? 'line-through' : ''}`}>{p.title}</span>
        {!small && <span className="num truncate opacity-75">{b.cont ? `until ${clock(p.end!)}` : `${clock(p.start!)}–${clock(p.end!)}`}{len > DAY_MIN - 1 ? '' : ''}</span>}
        {!b.cont && <span aria-hidden onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e as unknown as PointerEvent<HTMLDivElement>, 'resize') }}
          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize touch-none after:absolute after:bottom-0.5 after:left-1/2 after:h-[3px] after:w-6 after:-translate-x-1/2 after:rounded-full after:bg-current after:opacity-0 group-hover:after:opacity-40" />}
      </div>
      {task && <button type="button" onClick={() => togglePlan(p.id)} aria-label={p.done ? `Mark ${p.title} not done` : `Mark ${p.title} done`}
        className="absolute top-0 left-0 grid w-8 place-items-center" style={{ height: Math.min(32, h) }}>
        <span className={`grid size-4 place-items-center rounded-[5px] border-[1.5px] border-[#c27a45] ${p.done ? 'bg-[#c27a45] text-white' : 'bg-white/70'}`}>{p.done && <Check size={11} strokeWidth={3} aria-hidden />}</span>
      </button>}
    </div>
  )
}

export default function CalendarPage() {
  const plans = useStore((s) => s.plans)
  const { placePlan, togglePlan, savePlan } = useStore()
  const today = useToday()
  const now = useNow(60_000)
  const phone = useMedia('(max-width: 767px)')
  const [params, setParams] = useSearchParams()
  const [anchor, setAnchor] = useState<DayKey>(params.get('day') ?? today)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [placed, setPlaced] = useState<string | null>(null)
  const [newTask, setNewTask] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const cols = useRef<HTMLDivElement>(null)

  const week = weekStart(anchor)
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const shown = phone ? [anchor] : days
  const all = Object.values(plans)
  const tray = all.filter((p) => p.kind === 'task' && p.start == null && !p.done).sort((a, b) => (a.day ?? '9').localeCompare(b.day ?? '9') || a.at - b.at)
  const blocks = shown.map((d) => blocksFor(d, addDays(d, -1), all))
  const empty = blocks.every((b) => !b.length)
  const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes()

  useEffect(() => { if (params.get('day')) setParams({}, { replace: true }) }, [params, setParams])
  // open at the now line when today is in view; otherwise at the first event (or 7am)
  const starts = blocks.flat().map((b) => b.start)
  const firstStart = starts.length ? Math.min(...starts) : 7 * 60
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, (shown.includes(today) ? nowMin - 60 : firstStart - 30)) * PX
  }, [phone, anchor]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!placed) return; const id = setTimeout(() => setPlaced(null), 500); return () => clearTimeout(id) }, [placed])

  /** Day and snapped minute under a point, from the columns' live positions. */
  const at = (x: number, y: number) => {
    const els = [...(cols.current?.querySelectorAll<HTMLElement>('[data-col]') ?? [])]
    const el = els.find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right })
    if (!el) return null
    return { day: el.dataset.col!, min: snap((y - el.getBoundingClientRect().top) / PX) }
  }

  // ---------- pointer dragging (mouse and pen; on touch, blocks scroll the grid and the buttons do the moving) ----------
  const drag = useRef<{ mode: 'move' | 'resize' | 'tray'; plan: Plan; x: number; y: number; el: HTMLElement; ghost?: HTMLElement; moved: boolean; grab: number } | null>(null)
  const startDrag = (e: PointerEvent<HTMLElement>, plan: Plan, mode: 'move' | 'resize' | 'tray') => {
    if (e.button !== 0 || e.pointerType === 'touch') return
    const el = (mode === 'tray' ? e.currentTarget : e.currentTarget.closest('[data-block]')) as HTMLElement
    const grab = mode === 'move' ? (e.clientY - el.getBoundingClientRect().top) / PX : 0
    drag.current = { mode, plan, x: e.clientX, y: e.clientY, el, moved: false, grab }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => {
      const d = drag.current
      if (!d) return
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 5) return
      d.moved = true
      if (d.mode === 'resize') {
        const len = Math.max(SLOT, snap((d.plan.end! - d.plan.start!) + dy / PX))
        d.el.style.height = `${len * PX}px`
      } else if (d.mode === 'move') {
        d.el.style.transform = `translate(${dx}px, ${dy}px)`
        d.el.style.zIndex = '20'
        d.el.style.opacity = '0.9'
      } else {
        if (!d.ghost) {
          d.ghost = d.el.cloneNode(true) as HTMLElement
          const r = d.el.getBoundingClientRect()
          Object.assign(d.ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, zIndex: '60', pointerEvents: 'none', boxShadow: '0 12px 24px -8px rgb(46 36 25 / 0.5)' })
          document.body.append(d.ghost)
          d.el.style.opacity = '0.4'
        }
        d.ghost.style.transform = `translate(${dx}px, ${dy}px) rotate(-2deg)`
      }
    }
    const up = (e: globalThis.PointerEvent) => {
      const d = drag.current
      if (!d) return
      drag.current = null
      d.ghost?.remove()
      Object.assign(d.el.style, { transform: '', zIndex: '', opacity: '', height: '' })
      if (!d.moved) return
      // a drag ends without a click
      const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }
      addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', stop, { capture: true }), 0)
      if (d.mode === 'resize') {
        const len = Math.max(SLOT, snap((d.plan.end! - d.plan.start!) + (e.clientY - d.y) / PX))
        return placePlan(d.plan.id, d.plan.day!, d.plan.start!, d.plan.start! + len)
      }
      const spot = at(e.clientX, e.clientY - (d.mode === 'move' ? d.grab * PX : 0))
      if (!spot) return
      placePlan(d.plan.id, spot.day, Math.max(0, spot.min))
      setPlaced(d.plan.id)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up) }
  }, [placePlan]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Keyboard and touch: put a tray task on the day in view, at the next free-looking hour. */
  const schedule = (p: Plan) => {
    const day = p.day && (phone ? p.day === anchor : days.includes(p.day)) ? p.day : anchor
    const start = day === today ? Math.min(23 * 60, (Math.floor(nowMin / 60) + 1) * 60) : 9 * 60
    placePlan(p.id, day, start)
    setPlaced(p.id)
  }
  const addSlot = (e: PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>, day: DayKey) => {
    if (e.target !== e.currentTarget) return
    const min = snap((e.clientY - e.currentTarget.getBoundingClientRect().top) / PX - 30)
    setEditing({ kind: 'event', day, start: Math.max(0, min), end: Math.max(0, min) + 60 })
  }

  const rangeLabel = phone ? longDay(anchor)
    : `${parseDay(days[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${parseDay(days[6]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`

  const trayPanel = (
    <section aria-labelledby="tray-h" className="rounded-[24px] bg-card p-4 shadow-soft">
      <h2 id="tray-h" className="flex items-center gap-2 font-serif text-2xl"><ListTodo size={20} aria-hidden /> Tasks</h2>
      <p className="text-sm text-ink-soft">{phone ? 'Tap the calendar button to put one on this day. Open a task to edit or delete it.' : 'Drag one onto the calendar, or press its calendar button. Open a task to edit or delete it.'}</p>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newTask.trim()) { savePlan({ kind: 'task', title: newTask }); setNewTask('') } }}>
        <label htmlFor="new-task" className="sr-only">New task</label>
        <input id="new-task" className={`${field} min-w-0 flex-1`} value={newTask} onChange={(e) => setNewTask(e.target.value)} maxLength={80} placeholder="Add a task" />
        <button aria-label="Add task" className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-ink shadow-soft"><Plus size={20} aria-hidden /></button>
      </form>
      {tray.length ? (
        <ul className="mt-3 space-y-2">
          {tray.map((p) => (
            <li key={p.id} onPointerDown={(e) => startDrag(e, p, 'tray')}
              className="flex min-h-12 cursor-grab touch-pan-y items-center gap-1 rounded-2xl bg-[#fbecdc] py-1 pr-1 pl-1 shadow-[inset_1px_1px_0_#fff,0_3px_8px_-5px_rgb(46_36_25/0.5)] active:cursor-grabbing">
              <button type="button" onClick={() => togglePlan(p.id)} aria-label={`Mark ${p.title} done`} className="grid size-10 shrink-0 place-items-center">
                <span className="size-4 rounded-[5px] border-[1.5px] border-[#c27a45] bg-white/70" />
              </button>
              <button type="button" onClick={() => setEditing(p)} className="min-w-0 flex-1 py-1 text-left">
                <span className="block truncate font-medium">{p.title}</span>
                {p.day && <span className={`block text-xs ${p.day < today ? 'font-semibold text-[#8f3b22]' : 'text-ink-soft'}`}>{p.day === today ? 'Today' : p.day < today ? `Was due ${parseDay(p.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : parseDay(p.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>}
              </button>
              <button type="button" onClick={() => schedule(p)} aria-label={`Put ${p.title} on ${phone ? longDay(anchor) : 'the calendar'}`} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-white/60"><CalendarPlus size={17} aria-hidden /></button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 rounded-2xl border-2 border-dashed border-line p-4 text-sm text-ink-soft">No tasks waiting. Add one here, or type one into quick capture on Today.</p>}
    </section>
  )

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Calendar</h1>
          <p className="text-ink-soft" aria-live="polite">{rangeLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          <nav aria-label={phone ? 'Day' : 'Week'} className="flex items-center gap-1 rounded-full bg-card p-1 shadow-soft">
            <button onClick={() => setAnchor(addDays(anchor, phone ? -1 : -7))} aria-label={phone ? 'Previous day' : 'Previous week'} className="grid size-11 place-items-center rounded-full hover:bg-paper-2"><ChevronLeft size={20} aria-hidden /></button>
            <button onClick={() => setAnchor(today)} className="h-11 rounded-full px-3 font-semibold hover:bg-paper-2">Today</button>
            <button onClick={() => setAnchor(addDays(anchor, phone ? 1 : 7))} aria-label={phone ? 'Next day' : 'Next week'} className="grid size-11 place-items-center rounded-full hover:bg-paper-2"><ChevronRight size={20} aria-hidden /></button>
          </nav>
          <button onClick={() => setEditing({ kind: 'event', day: anchor, start: 9 * 60, end: 10 * 60 })} className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Event</button>
        </div>
      </header>

      {phone && (
        <div role="group" aria-label="Days this week" className="grid grid-cols-7 gap-1 rounded-[20px] bg-card p-1 shadow-soft">
          {days.map((d) => (
            <button key={d} onClick={() => setAnchor(d)} aria-pressed={d === anchor} aria-label={longDay(d)}
              className={`flex min-h-12 flex-col items-center justify-center rounded-2xl text-xs ${d === anchor ? 'bg-accent text-accent-ink' : d === today ? 'bg-paper-2 font-semibold' : ''}`}>
              <span aria-hidden>{parseDay(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
              <span className="num text-[15px] font-semibold" aria-hidden>{parseDay(d).getDate()}</span>
              {all.some((p) => p.day === d && p.start != null) && <span aria-hidden className={`mt-0.5 size-1 rounded-full ${d === anchor ? 'bg-accent-ink' : 'bg-accent'}`} />}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] md:gap-6">
        <section aria-label={phone ? `Schedule for ${longDay(anchor)}` : 'Week schedule'} className="relative overflow-hidden rounded-[28px] bg-card shadow-soft md:order-none">
          <p id="cal-keys" className="sr-only">Arrow up or down moves it 15 minutes; with Shift, changes its length. Left and right move it a day. Enter edits, Delete removes.</p>
          <div ref={scroller} className="h-[58vh] overflow-y-auto overscroll-contain md:h-[680px]">
            {/* day headings */}
            <div className="sticky top-0 z-20 grid border-b max-md:hidden border-line bg-card/95 backdrop-blur" style={{ gridTemplateColumns: `52px repeat(${shown.length}, minmax(0, 1fr))` }}>
              <div />
              {shown.map((d) => (
                <div key={d} className={`py-2 text-center ${d === today ? 'text-accent' : 'text-ink-soft'}`}>
                  <span className="block text-xs font-semibold uppercase">{parseDay(d).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <span className={`num mx-auto mt-0.5 grid size-8 place-items-center rounded-full text-[15px] font-semibold ${d === today ? 'bg-accent text-accent-ink' : 'text-ink'}`}>{parseDay(d).getDate()}</span>
                </div>
              ))}
            </div>
            <div ref={cols} className="relative grid" style={{ gridTemplateColumns: `52px repeat(${shown.length}, minmax(0, 1fr))`, height: 24 * HOUR }}>
              <div aria-hidden className="relative">
                {Array.from({ length: 23 }, (_, i) => <span key={i} className="num absolute right-2 -translate-y-1/2 text-[11px] text-ink-soft" style={{ top: (i + 1) * HOUR }}>{clock((i + 1) * 60)}</span>)}
              </div>
              {shown.map((d, i) => {
                const lay = layoutDay(blocks[i])
                return (
                  <div key={d} data-col={d} onDoubleClick={(e) => addSlot(e, d)}
                    className={`relative border-l border-line ${d === today ? 'bg-[#fdf3e7]' : ''}`}
                    style={{ backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${HOUR - 1}px, rgb(46 36 25 / 0.08) ${HOUR - 1}px ${HOUR}px), repeating-linear-gradient(180deg, transparent 0 ${HOUR / 2 - 1}px, rgb(46 36 25 / 0.035) ${HOUR / 2 - 1}px ${HOUR / 2}px)` }}>
                    {blocks[i].map((b, j) => <BlockView key={b.plan.id + (b.cont ? ':c' : '')} b={b} day={d} lay={lay[j]} placed={placed === b.plan.id && !b.cont}
                      onOpen={() => setEditing(b.plan)} onPointerDown={(e, mode) => startDrag(e, b.plan, mode)} />)}
                    {d === today && (
                      <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10" style={{ top: nowMin * PX }}>
                        <div className="h-[2px] bg-[#d6434c] shadow-[0_0_6px_rgb(214_67_76/0.5)]" />
                        <span className="absolute -top-[4px] -left-[5px] size-[10px] rounded-full bg-[#d6434c]" />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          {empty && (
            <div className="pointer-events-none absolute top-1/2 right-3 left-[64px] z-10 mx-auto w-fit -translate-y-1/2 rounded-2xl bg-card/95 px-5 py-4 text-center shadow-soft">
              <p className="font-serif text-2xl">{phone ? (anchor === today ? 'Nothing planned today' : 'Nothing planned') : 'A clear week'}</p>
              <p className="text-sm text-ink-soft">{phone ? 'Add an event, or put a task on this day.' : 'Add an event, double-click a time, or drag a task in from the tray.'}</p>
            </div>
          )}
        </section>
        {trayPanel}
      </div>
      {editing && <PlanDialog key={editing.id ?? 'new'} draft={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
