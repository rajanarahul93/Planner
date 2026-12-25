import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { BookOpen, CalendarClock, CircleAlert, GlassWater, ListTodo, Moon, Repeat2, Pencil, Smile, Sparkle, Sprout, StickyNote, Wallet, X } from 'lucide-react'
import { MAX_CAPTURE, parseCapture, type Capture } from '../lib/capture'
import { addDays, dayKey, parseDay } from '../lib/day'
import { categoryOf, formatMoney } from '../lib/money'
import { clock, repeatLabel } from '../lib/plans'
import { formatSleep, MOODS } from '../lib/wellbeing'
import { currentBookId, pref, useStore } from '../store'
import { count } from '../lib/text'

/** Cmd/Ctrl+K anywhere opens quick capture (AppShell sends this after showing Today). */
export const OPEN_CAPTURE = 'hb:capture'

const dayText = (d: string, today: string) =>
  d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : d === addDays(today, -1) ? 'yesterday'
    : parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) })

interface Look { icon: typeof Wallet; text: string; warn?: string; target: string }

/** What a chip says, where it flies, and any reason it won't save as hoped. */
function useLook() {
  const s = useStore()
  const today = dayKey()
  const cur = pref(s, 'currency', 'INR')
  const cid = currentBookId(s)
  const active = (role: string) => s.habits.find((h) => h.role === role && !h.archived)
  return (it: Capture): Look => {
    switch (it.kind) {
      case 'event': return { icon: CalendarClock, text: `${it.title} · ${dayText(it.day, today)}, ${clock(it.start)}–${clock(it.end)}${it.end > 1440 ? ' (next day)' : ''}`, target: '[data-fly="calendar"]' }
      case 'task': return { icon: it.repeat ? Repeat2 : ListTodo, text: `Task: ${it.title}${it.day ? ` · ${dayText(it.day, today)}` : ''}${it.start != null ? ` · ${clock(it.start)}` : ''}${it.repeat ? ` · ${repeatLabel(it.repeat)!.toLowerCase()}` : ''}`, warn: it.why, target: 'section[aria-labelledby="todo-h"]' }
      case 'expense': return { icon: Wallet, text: `${formatMoney(it.amount, cur)} · ${[...new Set([it.label || categoryOf(it.category).label, categoryOf(it.category).label])].join(' · ')}${it.day !== today ? ` · ${dayText(it.day, today)}` : ''}`, target: 'section[aria-labelledby="money-h"]' }
      case 'reading': return cid ? { icon: BookOpen, text: `${count(it.pages, 'page')} of ${s.books[cid].title}`, target: 'section[aria-labelledby="library-h"]' }
        : active('read') ? { icon: BookOpen, text: `${count(it.pages, 'page')} to ${active('read')!.name}`, target: 'section[aria-labelledby="habits-h"]' }
        : { icon: BookOpen, text: count(it.pages, 'page'), warn: 'No current book or Read habit, so this won\u2019t be saved', target: '' }
      case 'water': return active('water') ? { icon: GlassWater, text: `+${it.glasses} ${it.glasses === 1 ? 'glass' : 'glasses'} of water`, target: 'section[aria-labelledby="water-h"]' }
        : { icon: GlassWater, text: `${count(it.glasses, 'glass', 'glasses')} of water`, warn: 'No water habit, so this won\u2019t be saved', target: '' }
      case 'sleep': return { icon: Moon, text: `Slept ${formatSleep(it.minutes)} last night`, target: 'section[aria-labelledby="sleep-h"]' }
      case 'mood': return { icon: Smile, text: `Mood: ${MOODS.find((m) => m.mood === it.mood)?.label}${it.note ? ` · ${it.note}` : ''}`, target: 'section[aria-labelledby="mood-h"]' }
      case 'habit': {
        const h = s.habits.find((x) => x.id === it.habitId)
        return { icon: Sprout, text: h?.type === 'timer' ? `${it.name} +${it.amount} min` : h?.type === 'count' ? `${it.name} +${it.amount}` : `${it.name} done`, target: 'section[aria-labelledby="habits-h"]' }
      }
      case 'note': return { icon: StickyNote, text: `Note: ${it.text}`, target: '[data-fly="notes"], [data-fly="more"]' }
    }
  }
}

/** Each chip flies to its card: a copy animated with transform and opacity only. */
function fly(chips: HTMLElement[], targets: string[], fallback: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  chips.forEach((chip, i) => {
    const to = [...document.querySelectorAll<HTMLElement>(targets[i] || '_')].find((el) => el.offsetParent) ?? fallback
    const a = chip.getBoundingClientRect(), b = to.getBoundingClientRect()
    const ghost = chip.cloneNode(true) as HTMLElement
    Object.assign(ghost.style, { position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, margin: '0', zIndex: '60', pointerEvents: 'none' })
    document.body.append(ghost)
    const dx = b.left + Math.min(b.width, 240) / 2 - (a.left + a.width / 2)
    const dy = b.top + Math.min(b.height, 120) / 2 - (a.top + a.height / 2)
    ghost.animate([
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(0.8)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0 },
    ], { duration: 700, delay: i * 70, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }).finished.then(() => ghost.remove(), () => ghost.remove())
  })
}

function Chip({ look, seg, onEdit, onRemove, children }: { look: Look; seg: string; onEdit: (v: string) => void; onRemove: () => void; children?: ReactNode }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(seg)
  useEffect(() => setV(seg), [seg])
  const Icon = look.icon
  if (editing) return (
    <li className="w-full">
      <form className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/90 p-2 shadow-sm" onSubmit={(e) => { e.preventDefault(); onEdit(v); setEditing(false) }}>
        <label className="sr-only" htmlFor="chip-edit">Edit this part</label>
        <input id="chip-edit" autoFocus value={v} onChange={(e) => setV(e.target.value)} className="h-11 min-w-40 flex-1 rounded-xl border border-line bg-paper px-3" />
        <button type="button" onClick={() => { onEdit(`todo: ${v.replace(/^(todo|note):\s*/i, '')}`); setEditing(false) }} className="h-11 rounded-full border border-line px-3 text-sm font-semibold">Make it a task</button>
        <button type="button" onClick={() => { onEdit(`note: ${v.replace(/^(todo|note):\s*/i, '')}`); setEditing(false) }} className="h-11 rounded-full border border-line px-3 text-sm font-semibold">A note</button>
        <button className="h-11 rounded-full bg-accent px-4 text-sm font-semibold text-accent-ink">Done</button>
      </form>
    </li>
  )
  return (
    <li data-chip className={`flex min-h-11 max-w-full items-center gap-1.5 rounded-[22px] border bg-white/85 py-0.5 pr-0.5 pl-3 text-sm shadow-[0_1px_0_#fff,0_2px_6px_-2px_rgb(46_36_25/0.2)] ${look.warn ? 'border-[#e2b49a]' : 'border-white'}`}>
      <Icon size={16} aria-hidden className="shrink-0 self-start mt-3 text-ink-soft" />
      <span className="min-w-0 py-2 leading-snug">
        <span className="font-medium break-words">{look.text}</span>
        {look.warn && <span className="flex items-start gap-1 text-[12px] font-semibold text-[#8f3b22]"><CircleAlert size={14} aria-hidden className="mt-px shrink-0" />{look.warn}</span>}
      </span>
      {children}
      <button type="button" onClick={() => setEditing(true)} aria-label={`Edit: ${look.text}`} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-black/5"><Pencil size={14} aria-hidden /></button>
      <button type="button" onClick={onRemove} aria-label={`Remove: ${look.text}`} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-black/5"><X size={15} aria-hidden /></button>
    </li>
  )
}

export function QuickCapture() {
  const capture = useStore((s) => s.capture)
  const habits = useStore((s) => s.habits)
  const cur = useStore((s) => pref(s, 'currency', 'INR'))
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const look = useLook()
  const parsed = useMemo(() => parseCapture(text, { today: dayKey(), habits, cur }), [text, habits, cur])

  useEffect(() => {
    const open = () => { box.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); input.current?.focus() }
    addEventListener(OPEN_CAPTURE, open)
    return () => removeEventListener(OPEN_CAPTURE, open)
  }, [])

  const setSeg = (i: number, v: string | null) => setText(parsed.map((p, j) => (j === i ? v : p.seg)).filter((x) => x && x.trim()).join(', '))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!parsed.length) return
    const looks = parsed.map((p) => look(p.item))
    fly([...(list.current?.querySelectorAll<HTMLElement>('[data-chip]') ?? [])], looks.map((l) => l.target), box.current!)
    capture(parsed.map((p) => p.item))
    setText('')
  }

  return (
    <section ref={box} aria-labelledby="capture-h" className="rounded-[24px] bg-card p-2 shadow-soft md:p-3">
      <h2 id="capture-h" className="sr-only">Quick capture</h2>
      <form onSubmit={submit} className="flex items-center gap-2">
        <Sparkle size={20} aria-hidden className="ml-2 shrink-0 text-accent" />
        <label htmlFor="capture" className="sr-only">What's on your mind?</label>
        <input ref={input} id="capture" value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_CAPTURE} autoComplete="off" enterKeyHint="done"
          placeholder="What's on your mind?" aria-describedby="capture-help"
          className="h-12 min-w-0 flex-1 rounded-2xl bg-transparent px-1 text-[16px] placeholder:text-ink-soft/80 focus:outline-none" />
        <kbd className="mr-1 hidden shrink-0 rounded-md border border-line px-1.5 py-0.5 text-xs text-ink-soft md:block" aria-hidden>{/Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</kbd>
        <button disabled={!parsed.length} className="h-11 shrink-0 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft disabled:opacity-40">Save</button>
      </form>
      <p id="capture-help" className="sr-only">Separate things with commas, like: dentist tue 3pm, spent 120 on lunch, read 20 pages. Each part shows below before you save.</p>
      {parsed.length > 0 && (
        <div className="px-1 pt-2 pb-1">
          <p className="mb-1.5 px-1 text-[13px] font-semibold text-ink-soft" aria-live="polite">{parsed.length} {parsed.length === 1 ? 'thing' : 'things'} to save. Check them, then press Save.</p>
          <ul ref={list} className="flex flex-wrap gap-2">
            {parsed.map((p, i) => <Chip key={`${i}:${p.seg}`} seg={p.seg} look={look(p.item)} onEdit={(v) => setSeg(i, v)} onRemove={() => setSeg(i, null)} />)}
          </ul>
        </div>
      )}
    </section>
  )
}
