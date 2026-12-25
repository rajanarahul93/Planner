import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useReducedMotionConfig } from 'motion/react'
import { ChevronDown, Pause, Play, X } from 'lucide-react'
import { parseDay } from '../lib/day'
import { useActive, useMedia, useNow, useToday } from '../lib/hooks'
import {
  breathPhase, minuteEnds, formatSleep, MOODS, SLEEP_MAX, SLEEP_STEP, sleepAngle, sleepFromPoint, sleepText, sleepWeek, snapSleep,
} from '../lib/wellbeing'
import { SKY } from '../scene/palette'
import { useStore } from '../store'

// One light for all three cards, from the upper left like the water card's window: a soft tint, brighter where the light falls.
export const TINT = {
  library: ['#fbefe0', '#efd9bd'],
  money: ['#f1f5e8', '#dfe8cf'],
  vision: ['#fdf0ec', '#f2d9d0'],
  mood: ['#fdf1e6', '#f5dccb'],
  sleep: ['#f0f0f9', '#dcdcf0'],
  breathe: ['#f7effa', '#e8daf2'],
  todo: ['#fbf6e4', '#efe4c6'],
} as const
const tinted = ([hi, lo]: readonly [string, string]) => ({
  background: `radial-gradient(130% 95% at 0% 0%, rgb(255 255 255 / 0.75) 0%, transparent 55%), linear-gradient(155deg, ${hi} 0%, ${lo} 100%)`,
  boxShadow: 'inset 1px 1px 0 rgb(255 255 255 / 0.8), inset -1px -1px 0 rgb(46 36 25 / 0.05), 0 10px 30px -12px rgb(var(--shadow) / 0.35)',
})

/** A tinted card. With `summary`, phones show just the title and summary until tapped, to keep Today short. */
export function Card({ id, title, sub, tint, className = '', action, summary, keepOpen, children }: {
  id: string; title: string; sub?: ReactNode; action?: ReactNode; tint: keyof typeof TINT; className?: string; children: ReactNode
  summary?: ReactNode; keepOpen?: boolean
}) {
  const root = useRef<HTMLElement>(null)
  const active = useActive(root)
  const phone = useMedia('(max-width: 639px)')
  const [open, setOpen] = useState(false)
  const foldable = phone && summary != null
  const folded = foldable && !open && !keepOpen
  return (
    <section ref={root} aria-labelledby={id} data-paused={!active} data-folded={folded}
      className={`relative flex flex-col rounded-[28px] p-4 md:p-6 ${folded ? '' : foldable ? 'col-span-2' : ''} ${className}`} style={tinted(TINT[tint])}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className={`font-serif ${folded ? 'text-2xl' : 'text-3xl'}`}>{title}</h2>
          {folded ? <p className="text-[13px] font-medium text-ink-soft">{summary}</p> : sub && <p className="text-[13px] font-medium text-ink-soft">{sub}</p>}
        </div>
        {foldable && !keepOpen ? (
          // the whole folded card is the button; open, it shrinks back to its chevron
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={!folded} aria-label={folded ? `Open ${title}` : `Fold ${title}`}
            className={`grid size-11 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-white/50 ${folded ? 'after:absolute after:inset-0 after:rounded-[28px]' : ''}`}>
            <ChevronDown size={20} aria-hidden className={`transition-transform motion-reduce:transition-none ${folded ? '' : 'rotate-180'}`} />
          </button>
        ) : action}
      </div>
      {!folded && children}
    </section>
  )
}

const weekday = (day: string, style: 'short' | 'narrow' = 'short') => parseDay(day).toLocaleDateString(undefined, { weekday: style })

// ---------- Sleep ----------

const DIAL = { w: 260, h: 172, cx: 130, cy: 132, r: 104 } // the disc runs 40 below the arc's ends so 0 and 12 have room
const HOUR_LABELS = [0, 3, 6, 9, 12].map((h) => ({ h, ...onArcAt(h * 60, DIAL.r - 20) }))
// Stars, kept clear of the hour labels, the track, the moon's path and the readout.
const STARS = [[48, 60], [92, 28], [166, 26], [214, 62], [36, 104], [228, 106], [118, 18], [70, 44], [196, 40], [130, 70], [24, 150], [236, 150], [60, 160], [200, 160]]
  .filter(([x, y]) => {
    const d = Math.hypot(x - DIAL.cx, y - DIAL.cy)
    const nearLabel = HOUR_LABELS.some((l) => Math.hypot(x - l.x, y - l.y) < 16)
    const onTrack = y < DIAL.cy + 16 && Math.abs(d - DIAL.r) < 14
    const inReadout = x > 56 && x < 204 && y > 80 && y < 124
    return !nearLabel && !onTrack && !inReadout && (y > DIAL.cy ? true : d < DIAL.r + 16)
  })
function onArcAt(min: number, r: number) {
  const a = Math.PI * (1 - min / (12 * 60))
  return { x: 130 + r * Math.cos(a), y: 132 - r * Math.sin(a) }
}
const onArc = (min: number, r = DIAL.r) => {
  const a = sleepAngle(min)
  return { x: DIAL.cx + r * Math.cos(a), y: DIAL.cy - r * Math.sin(a) }
}

export function SleepCard() {
  const { sleep, setSleep } = useStore()
  const today = useToday()
  const [day, setDay] = useState(today) // the day you woke up
  useEffect(() => setDay(today), [today])
  const saved = sleep[day]?.minutes ?? null
  const [draft, setDraft] = useState<number | null>(null) // live value while dragging
  const shown = draft ?? saved
  const svg = useRef<SVGSVGElement>(null)

  const read = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    return sleepFromPoint(((e.clientX - r.left) / r.width) * DIAL.w, ((e.clientY - r.top) / r.height) * DIAL.h, DIAL.cx, DIAL.cy)
  }
  // A ref, not state: moves that arrive before React re-renders after pointerdown must still count,
  // and the saved value is read from the pointerup position, never from a possibly stale render.
  const dragging = useRef<number | null>(null)
  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = e.pointerId
    setDraft(read(e))
  }
  const move = (e: PointerEvent) => { if (dragging.current === e.pointerId) setDraft(read(e)) }
  const up = (e: PointerEvent) => {
    if (dragging.current !== e.pointerId) return
    dragging.current = null
    setSleep(day, read(e))
    setDraft(null)
  }
  const cancel = () => { dragging.current = null; setDraft(null) }
  const key = (e: KeyboardEvent) => {
    const base = saved ?? 0
    const next = { ArrowRight: base + SLEEP_STEP, ArrowUp: base + SLEEP_STEP, ArrowLeft: base - SLEEP_STEP, ArrowDown: base - SLEEP_STEP,
      PageUp: base + 60, PageDown: base - 60, Home: 0, End: SLEEP_MAX }[e.key]
    if (next == null) return
    e.preventDefault()
    setSleep(day, snapSleep(next)) // quick key presses fold into one undo step
  }

  const week = sleepWeek(today, sleep)
  const moon = onArc(shown ?? 0)
  const isToday = day === today
  const night = SKY.night

  return (
    <Card id="sleep-h" tint="sleep" title="Sleep" sub={isToday ? 'Last night, saved to today' : `Night before ${weekday(day)}`}
      summary={sleep[today] ? formatSleep(sleep[today].minutes) + ' last night' : 'Not logged yet'}>
      <div role="slider" tabIndex={0} aria-label={`Hours slept, night before ${isToday ? 'today' : weekday(day)}`}
        aria-valuemin={0} aria-valuemax={SLEEP_MAX} aria-valuenow={shown ?? 0} aria-valuetext={sleepText(shown)} onKeyDown={key}
        className="relative mx-auto mt-3 w-full max-w-[300px] rounded-[20px] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus">
        <svg ref={svg} viewBox={`0 0 ${DIAL.w} ${DIAL.h}`} className="block w-full touch-none select-none" aria-hidden
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
          <defs>
            <linearGradient id="sNight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={night.top} /><stop offset="0.7" stopColor={night.mid} /><stop offset="1" stopColor={night.bot} />
            </linearGradient>
            <radialGradient id="sMoon" cx="0.35" cy="0.35" r="0.7"><stop offset="0" stopColor="#fffbea" /><stop offset="1" stopColor="#e5ddb8" /></radialGradient>
          </defs>
          <path d={`M${DIAL.cx - DIAL.r - 18} ${DIAL.cy} A${DIAL.r + 18} ${DIAL.r + 18} 0 0 1 ${DIAL.cx + DIAL.r + 18} ${DIAL.cy} L${DIAL.cx + DIAL.r + 18} ${DIAL.h - 16} Q${DIAL.cx + DIAL.r + 18} ${DIAL.h} ${DIAL.cx + DIAL.r + 2} ${DIAL.h} L${DIAL.cx - DIAL.r - 2} ${DIAL.h} Q${DIAL.cx - DIAL.r - 18} ${DIAL.h} ${DIAL.cx - DIAL.r - 18} ${DIAL.h - 16} Z`} fill="url(#sNight)" />
          {STARS.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 3 ? 1 : 1.5} fill="#fff" opacity="0.75" className="loop" style={{ animation: `twinkle ${3 + i * 0.4}s ease-in-out ${-i}s infinite` }} />
          ))}
          <path d={`M${DIAL.cx - DIAL.r} ${DIAL.cy} A${DIAL.r} ${DIAL.r} 0 0 1 ${DIAL.cx + DIAL.r} ${DIAL.cy}`} fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="10" strokeLinecap="round" />
          {shown != null && shown > 0 && (
            <path d={`M${DIAL.cx - DIAL.r} ${DIAL.cy} A${DIAL.r} ${DIAL.r} 0 0 1 ${moon.x} ${moon.y}`} fill="none" stroke="#c9b8f2" strokeWidth="10" strokeLinecap="round" />
          )}
          {HOUR_LABELS.map((l) => <text key={l.h} x={l.x} y={l.y + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff" opacity="0.75">{l.h}</text>)}
          <g transform={`translate(${moon.x} ${moon.y})`} opacity={shown == null ? 0.55 : 1}>
            <circle r="22" fill="transparent" />
            <circle r="13" fill="url(#sMoon)" stroke={shown == null ? '#fff' : 'none'} strokeDasharray="3 3" />
            <circle cx="-4" cy="3" r="2.4" fill="#d6cca2" /><circle cx="4" cy="-4" r="1.6" fill="#d6cca2" />
          </g>
        </svg>
        <p className="pointer-events-none absolute inset-x-0 top-[57%] -translate-y-1/2 text-center" aria-hidden>
          <span className={shown == null ? 'text-[17px] font-semibold text-white/75' : 'num text-[30px] leading-none text-white'}>{formatSleep(shown)}</span>
        </p>
      </div>
      <div className="mt-2 flex h-6 items-center justify-center">
        {saved != null && (
          <button type="button" onClick={() => setSleep(day, null)} className="inline-flex items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-ink-soft hover:text-ink">
            <X size={14} aria-hidden /> Clear
          </button>
        )}
      </div>

      <div className="mt-auto pt-2">
        <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Last 7 nights">
          {week.map((n) => {
            const h = n.minutes == null ? 0 : Math.max(3, (Math.min(n.minutes, 600) / 600) * 52)
            return (
              <button key={n.day} type="button" onClick={() => setDay(n.day)} aria-pressed={n.day === day}
                aria-label={`${weekday(n.day, 'short')}: ${n.minutes == null ? 'not logged' : sleepText(n.minutes)}`}
                className={`flex min-h-11 flex-col items-center gap-1 rounded-xl py-1 ${n.day === day ? 'bg-paper-2' : ''}`}>
                <span className="relative flex h-[52px] w-full items-end justify-center">
                  {n.minutes == null
                    ? <span className="h-[52px] w-3 rounded-full border-[1.5px] border-dashed border-ink-soft/40" />
                    : <span className="w-3 rounded-full bg-[#8f78d6]" style={{ height: h }} />}
                </span>
                <span className="text-[11px] font-semibold text-ink-soft">
                  {n.minutes == null ? '–' : n.minutes === 0 ? '0' : (n.minutes / 60).toFixed(n.minutes % 60 ? 1 : 0)}
                </span>
                <span className="text-[11px] font-semibold">{weekday(n.day, 'narrow')}</span>
              </button>
            )
          })}
        </div>
      </div>
    </Card>
  )
}

// ---------- Breathe ----------

export function BreatheCard() {
  const { habits, timers, logBreath } = useStore()
  const reduce = useReducedMotionConfig()
  const med = habits.find((h) => h.role === 'meditate' && h.type === 'timer')
  const canLog = !!med && !med.archived
  const timerStart = med ? timers[med.id] : undefined
  const [start, setStart] = useState<number | null>(null)
  const busy = useRef<[number, number][]>([]) // spans the meditate timer ran during this session
  const now = useNow(250, start != null)

  useEffect(() => {
    if (start == null || timerStart == null) return
    return () => { busy.current.push([timerStart, Date.now()]) } // the timer stopped (or the session ended)
  }, [start, timerStart])

  // Book each minute as it finishes, so closing the tab loses at most the minute in progress.
  const booked = useRef(0)
  const book = useRef(() => {})
  book.current = () => {
    if (start == null || !canLog) return
    const at = Date.now()
    const spans: [number, number][] = [...busy.current, ...(timerStart != null ? [[timerStart, at] as [number, number]] : [])]
    const ends = minuteEnds(start, at, spans)
    if (ends.length > booked.current) {
      logBreath(ends.slice(booked.current), String(start), ends.length)
      booked.current = ends.length
    }
  }
  useEffect(() => {
    if (start == null) return
    // runs while the tab is hidden too (throttled), and once more as the page is hidden or closed
    const id = setInterval(() => book.current(), 1000)
    const now = () => book.current()
    const hide = () => { if (document.hidden) book.current() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', now)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', now) }
  }, [start])

  const begin = () => { busy.current = []; booked.current = 0; setStart(Date.now()) }
  const stop = () => {
    book.current()
    setStart(null)
  }

  const elapsed = start == null ? 0 : Math.max(0, now - start)
  const ph = breathPhase(elapsed)
  const mins = Math.floor(elapsed / 60_000)
  const clock = `${mins}:${String(Math.floor(elapsed / 1000) % 60).padStart(2, '0')}`
  const note = !med ? 'No meditate habit, so sessions are not logged.'
    : med.archived ? `${med.name} is archived, so sessions are not logged.`
    : timerStart != null ? `${med.name}'s timer is running, so that time is already counted.`
    : `Finished minutes go to ${med.name}.`

  return (
    <Card id="breathe-h" tint="breathe" title="Breathe" sub="4 seconds in, 6 out" summary="4 in, 6 out" keepOpen={start != null}>
      <div className="relative mx-auto mt-3 grid aspect-square w-full max-w-[220px] place-items-center">
        <svg viewBox="-100 -100 200 200" className="absolute inset-0 size-full" aria-hidden>
          <defs>
            <radialGradient id="bPetal" cx="0.5" cy="0.95" r="0.95"><stop offset="0" stopColor="#efe6ff" /><stop offset="0.55" stopColor="#bba5f2" /><stop offset="1" stopColor="#8a6bdc" /></radialGradient>
            {/* the light: bright upper left, shade lower right, laid over the whole flower */}
            <linearGradient id="bLight" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="0.5" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#3b2370" stopOpacity="0.28" />
            </linearGradient>
            <radialGradient id="bShadow"><stop offset="0" stopColor="#4a3372" stopOpacity="0.22" /><stop offset="1" stopColor="#4a3372" stopOpacity="0" /></radialGradient>
            <radialGradient id="bDisc" cx="0.4" cy="0.35" r="0.7"><stop offset="0" stopColor="#fff" stopOpacity="0.85" /><stop offset="1" stopColor="#fff" stopOpacity="0.35" /></radialGradient>
            <mask id="bFlower">{Array.from({ length: 6 }, (_, i) => <ellipse key={i} cx="0" cy="-40" rx="26" ry="44" fill="#fff" transform={`rotate(${i * 60})`} />)}</mask>
          </defs>
          <circle r="92" fill="url(#bDisc)" />
          <ellipse cx="8" cy="12" rx="84" ry="80" fill="url(#bShadow)" />
          <g className={start != null ? 'loop' : ''}
            style={start != null && !reduce
              ? { animation: 'breathe 10s infinite', animationDelay: `${-(elapsed % 10_000)}ms`, transformOrigin: '0 0' }
              : { transform: `scale(${start != null && reduce ? 0.75 : 0.62})`, transformOrigin: '0 0' }}>
            {Array.from({ length: 6 }, (_, i) => (
              <g key={i} transform={`rotate(${i * 60})`}>
                <ellipse cx="0" cy="-40" rx="26" ry="44" fill="url(#bPetal)" opacity="0.62" style={{ mixBlendMode: 'multiply' }} />
                <ellipse cx="0" cy="-40" rx="26" ry="44" fill="none" stroke="#6d4fc4" strokeOpacity="0.3" strokeWidth="1" />
                <path d="M0 -6 Q2 -40 0 -76" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.4" fill="none" strokeLinecap="round" />
              </g>
            ))}
            <rect x="-90" y="-90" width="180" height="180" fill="url(#bLight)" mask="url(#bFlower)" />
            <circle r="16" fill="#fff7e6" />
            <circle cx="-4" cy="-5" r="6" fill="#fff" opacity="0.8" />
          </g>
        </svg>
        <p className="relative text-center" aria-live="polite">
          {start == null ? <span className="text-[15px] font-semibold text-ink">Ready</span> : (
            <>
              <span className="block text-[17px] font-semibold text-ink">{ph.phase === 'in' ? 'Breathe in' : 'Breathe out'}</span>
              <span aria-hidden className={`num block leading-none text-ink ${reduce ? 'text-5xl' : 'text-2xl opacity-80'}`}>{ph.left}</span>
            </>
          )}
        </p>
      </div>
      <p className="mt-2 text-center text-[13px] font-medium tabular-nums text-ink-soft">
        {start == null ? note : `${clock} · ${mins} finished minute${mins === 1 ? '' : 's'}`}
      </p>
      <div className="mt-auto flex justify-center pt-3">
        <button type="button" onClick={start == null ? begin : stop}
          className="flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[16px] font-semibold text-accent-ink shadow-soft transition-transform active:scale-[0.97]">
          {start == null ? <><Play size={18} aria-hidden /> Start</> : <><Pause size={18} aria-hidden /> Stop</>}
        </button>
      </div>
    </Card>
  )
}

// ---------- Mood ----------

const FACE = {
  1: { skin: MOODS[0].color, cheek: null },
  2: { skin: MOODS[1].color, cheek: null },
  3: { skin: MOODS[2].color, cheek: null },
  4: { skin: MOODS[3].color, cheek: '#ef8f72' },
  5: { skin: MOODS[4].color, cheek: '#e8705e' },
} as const

export function Face({ mood }: { mood: 1 | 2 | 3 | 4 | 5 }) {
  const f = FACE[mood]
  const gid = `face${useId().replace(/:/g, '')}`
  const ink = '#3a2a22'
  return (
    <svg viewBox="0 0 48 48" className="size-full" aria-hidden>
      <defs>
        <radialGradient id={gid} cx="0.36" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.6" /><stop offset="0.45" stopColor={f.skin} /><stop offset="1" stopColor={f.skin} /></radialGradient>
      </defs>
      <ellipse cx="24" cy="44.5" rx="13" ry="2" fill="#2e2419" opacity="0.12" />
      <circle cx="24" cy="23" r="20" fill={`url(#${gid})`} />
      <circle cx="24" cy="23" r="20" fill="none" stroke={ink} strokeOpacity="0.12" />
      {f.cheek && <><ellipse cx="13" cy="28" rx="4" ry="2.6" fill={f.cheek} opacity="0.55" /><ellipse cx="35" cy="28" rx="4" ry="2.6" fill={f.cheek} opacity="0.55" /></>}
      <g stroke={ink} strokeWidth="2.2" strokeLinecap="round" fill="none">
        {/* rough: worn out — heavy lids, brows raised in the middle (sad, not cross), a long wobbly frown */}
        {mood === 1 && <><path d="M12 17.5 Q15.5 15 19.5 14.5" strokeWidth="1.8" /><path d="M36 17.5 Q32.5 15 28.5 14.5" strokeWidth="1.8" />
          <path d="M14 22.5 Q17.5 21 21 23" /><path d="M27 23 Q30.5 21 34 22.5" />
          <path d="M15.5 35.5 Q19 31.5 24 33 Q29 31.5 32.5 35.5" /></>}
        {mood === 2 && <path d="M17 33.5 Q24 29.5 31 33.5" />}
        {mood === 3 && <path d="M17.5 32 L30.5 32" />}
        {mood === 4 && <path d="M16 29.5 Q24 37 32 29.5" />}
        {mood === 5 && <><path d="M13.5 21.5 Q17 17 20.5 21.5" /><path d="M27.5 21.5 Q31 17 34.5 21.5" /></>}
      </g>
      {mood === 5
        ? <path d="M14.5 27.5 Q24 41 33.5 27.5 Z" fill={ink} />
        : mood === 1
          ? <><path d="M15 23 Q17.5 26.5 20.5 23.5 Z" fill={ink} /><path d="M27.5 23.5 Q30.5 26.5 33 23 Z" fill={ink} />
            <path d="M13.5 27 Q11.5 31 13.5 32.5 Q15.5 31 13.5 27 Z" fill="#7fb6e6" stroke="#5a8fc4" strokeWidth="0.6" /></>
          : <><circle cx="17.5" cy="21.5" r="2.2" fill={ink} /><circle cx="30.5" cy="21.5" r="2.2" fill={ink} /></>}
      {mood === 5 && <path d="M19.5 33.5 Q24 37.5 28.5 33.5 Q24 31.5 19.5 33.5 Z" fill="#e8705e" />}
      <circle cx="16" cy="13" r="3" fill="#fff" opacity="0.45" />
    </svg>
  )
}

export function MoodCard() {
  const { moods, setMood } = useStore()
  const today = useToday()
  const cur = moods[today]
  const [note, setNote] = useState(cur?.note ?? '')
  useEffect(() => setNote(cur?.note ?? ''), [cur?.note]) // undo or another tab changed it
  const saveNote = () => { if (cur && note !== cur.note) setMood(today, cur.mood, note) }

  return (
    <Card id="mood-h" tint="mood" title="Mood" sub="How is today going?" className="col-span-2"
      summary={cur ? `${MOODS.find((m) => m.mood === cur.mood)?.label ?? 'Logged'}${cur.note ? ` · ${cur.note}` : ''}` : 'How is today going?'}>
      <fieldset className="mt-3">
        <legend className="sr-only">Today's mood</legend>
        <div className="flex justify-between gap-1">
          {MOODS.map((m) => (
            <label key={m.mood} className="group flex w-14 cursor-pointer flex-col items-center gap-1 sm:w-20">
              <input type="radio" name="mood" value={m.mood} checked={cur?.mood === m.mood} onChange={() => setMood(today, m.mood, note)} className="peer sr-only" />
              <span className={`block size-12 rounded-full transition-transform duration-200 group-hover:-translate-y-0.5 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus sm:size-16 ${cur?.mood === m.mood ? 'scale-110' : cur ? 'opacity-55 saturate-50' : ''}`}>
                <Face mood={m.mood} />
              </span>
              <span className={`text-[12px] font-semibold ${cur?.mood === m.mood ? 'text-ink' : 'text-ink-soft'}`}>{m.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <form className="mt-3" onSubmit={(e) => { e.preventDefault(); saveNote(); (e.currentTarget.elements[0] as HTMLInputElement).blur() }}>
        <label htmlFor="mood-note" className="sr-only">Note about today</label>
        <input id="mood-note" type="text" maxLength={80} value={note} disabled={!cur} onChange={(e) => setNote(e.target.value)} onBlur={saveNote}
          placeholder={cur ? 'One line about today (optional)' : 'Pick a face first'}
          className="h-11 w-full rounded-2xl border border-line bg-paper px-4 text-[15px] placeholder:text-ink-soft/80 disabled:opacity-60" />
      </form>
    </Card>
  )
}
