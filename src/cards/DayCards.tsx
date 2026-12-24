import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { Pause, Play, X } from 'lucide-react'
import { parseDay } from '../lib/day'
import { useActive, useNow, useToday } from '../lib/hooks'
import {
  breatheCredit, breathPhase, formatSleep, MOODS, SLEEP_MAX, SLEEP_STEP, sleepAngle, sleepFromPoint, sleepText, sleepWeek, snapSleep,
} from '../lib/wellbeing'
import { SKY } from '../scene/palette'
import { useStore } from '../store'

function Card({ id, title, sub, className = '', children }: { id: string; title: string; sub?: ReactNode; className?: string; children: ReactNode }) {
  const root = useRef<HTMLElement>(null)
  const active = useActive(root)
  return (
    <section ref={root} aria-labelledby={id} data-paused={!active} className={`flex flex-col rounded-[28px] bg-card p-4 shadow-soft md:p-6 ${className}`}>
      <h2 id={id} className="font-serif text-3xl">{title}</h2>
      {sub && <p className="text-[13px] font-medium text-ink-soft">{sub}</p>}
      {children}
    </section>
  )
}

const weekday = (day: string, style: 'short' | 'narrow' = 'short') => parseDay(day).toLocaleDateString(undefined, { weekday: style })

// ---------- Sleep ----------

const DIAL = { w: 260, h: 150, cx: 130, cy: 132, r: 104 }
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
  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDraft(read(e))
  }
  const move = (e: PointerEvent) => { if (draft != null) setDraft(read(e)) }
  const up = () => {
    if (draft != null) setSleep(day, draft)
    setDraft(null)
  }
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
    <Card id="sleep-h" title="Sleep" sub={`Night before ${isToday ? 'today' : weekday(day, 'short')} · saved to the day you woke`}>
      <div role="slider" tabIndex={0} aria-label={`Hours slept, night before ${isToday ? 'today' : weekday(day)}`}
        aria-valuemin={0} aria-valuemax={SLEEP_MAX} aria-valuenow={shown ?? 0} aria-valuetext={sleepText(shown)} onKeyDown={key}
        className="relative mx-auto mt-3 w-full max-w-[300px] rounded-[20px] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus">
        <svg ref={svg} viewBox={`0 0 ${DIAL.w} ${DIAL.h}`} className="block w-full touch-none select-none" aria-hidden
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)}>
          <defs>
            <linearGradient id="sNight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={night.top} /><stop offset="0.7" stopColor={night.mid} /><stop offset="1" stopColor={night.bot} />
            </linearGradient>
            <radialGradient id="sMoon" cx="0.35" cy="0.35" r="0.7"><stop offset="0" stopColor="#fffbea" /><stop offset="1" stopColor="#e5ddb8" /></radialGradient>
          </defs>
          <path d={`M${DIAL.cx - DIAL.r - 18} ${DIAL.cy} A${DIAL.r + 18} ${DIAL.r + 18} 0 0 1 ${DIAL.cx + DIAL.r + 18} ${DIAL.cy} Z`} fill="url(#sNight)" />
          {[[60, 50], [96, 30], [160, 40], [188, 74], [76, 96], [130, 64], [210, 110], [44, 112]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 3 ? 1 : 1.5} fill="#fff" opacity="0.75" className="loop" style={{ animation: `twinkle ${3 + i * 0.4}s ease-in-out ${-i}s infinite` }} />
          ))}
          <path d={`M${DIAL.cx - DIAL.r} ${DIAL.cy} A${DIAL.r} ${DIAL.r} 0 0 1 ${DIAL.cx + DIAL.r} ${DIAL.cy}`} fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="10" strokeLinecap="round" />
          {shown != null && shown > 0 && (
            <path d={`M${DIAL.cx - DIAL.r} ${DIAL.cy} A${DIAL.r} ${DIAL.r} 0 0 1 ${moon.x} ${moon.y}`} fill="none" stroke="#c9b8f2" strokeWidth="10" strokeLinecap="round" />
          )}
          {[0, 3, 6, 9, 12].map((h) => {
            const p = onArc(h * 60, DIAL.r - 20)
            return <text key={h} x={p.x} y={p.y + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff" opacity="0.7">{h}</text>
          })}
          <g transform={`translate(${moon.x} ${moon.y})`} opacity={shown == null ? 0.55 : 1}>
            <circle r="22" fill="transparent" />
            <circle r="13" fill="url(#sMoon)" stroke={shown == null ? '#fff' : 'none'} strokeDasharray="3 3" />
            <circle cx="-4" cy="3" r="2.4" fill="#d6cca2" /><circle cx="4" cy="-4" r="1.6" fill="#d6cca2" />
          </g>
        </svg>
        <p className="pointer-events-none absolute inset-x-0 top-[62%] -translate-y-1/2 text-center" aria-hidden>
          <span className={shown == null ? 'text-[17px] font-semibold text-white/75' : 'font-display text-[30px] leading-none text-white'}>{formatSleep(shown)}</span>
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
  const reduce = useReducedMotion()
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

  const begin = () => { busy.current = []; setStart(Date.now()) }
  const stop = () => {
    if (start == null) return
    const end = Date.now()
    const spans: [number, number][] = [...busy.current, ...(timerStart != null ? [[timerStart, end] as [number, number]] : [])]
    if (canLog) logBreath(breatheCredit(start, end, spans), end)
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
    <Card id="breathe-h" title="Breathe" sub="4 seconds in, 6 out">
      <div className="relative mx-auto mt-3 grid aspect-square w-full max-w-[220px] place-items-center">
        <svg viewBox="-100 -100 200 200" className="absolute inset-0 size-full" aria-hidden>
          <defs>
            <radialGradient id="bPetal" cx="0.5" cy="0.9" r="0.9"><stop offset="0" stopColor="#d9c9ff" /><stop offset="1" stopColor="#9a7ee6" /></radialGradient>
          </defs>
          <circle r="92" fill="#efe8fb" />
          <g className={start != null ? 'loop' : ''}
            style={start != null && !reduce
              ? { animation: 'breathe 10s infinite', animationDelay: `${-(elapsed % 10_000)}ms`, transformOrigin: '0 0' }
              : { transform: `scale(${start != null && reduce ? 0.75 : 0.62})`, transformOrigin: '0 0' }}>
            {Array.from({ length: 6 }, (_, i) => (
              <ellipse key={i} cx="0" cy="-40" rx="26" ry="44" fill="url(#bPetal)" opacity="0.5" transform={`rotate(${i * 60})`} style={{ mixBlendMode: 'multiply' }} />
            ))}
            <circle r="16" fill="#fff7e6" opacity="0.9" />
          </g>
        </svg>
        <p className="relative text-center" aria-live="polite">
          {start == null ? <span className="text-[15px] font-semibold text-ink">Ready</span> : (
            <>
              <span className="block text-[17px] font-semibold text-ink">{ph.phase === 'in' ? 'Breathe in' : 'Breathe out'}</span>
              <span aria-hidden className={`block font-display leading-none text-ink ${reduce ? 'text-5xl' : 'text-2xl opacity-80'}`}>{ph.left}</span>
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
  1: { skin: '#a9bdd2', cheek: null },
  2: { skin: '#c3b4e0', cheek: null },
  3: { skin: '#f1d68f', cheek: null },
  4: { skin: '#f6bb83', cheek: '#ef8f72' },
  5: { skin: '#f8a46f', cheek: '#e8705e' },
} as const

function Face({ mood }: { mood: 1 | 2 | 3 | 4 | 5 }) {
  const f = FACE[mood]
  const ink = '#3a2a22'
  return (
    <svg viewBox="0 0 48 48" className="size-full" aria-hidden>
      <defs>
        <radialGradient id={`face${mood}`} cx="0.36" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.6" /><stop offset="0.45" stopColor={f.skin} /><stop offset="1" stopColor={f.skin} /></radialGradient>
      </defs>
      <ellipse cx="24" cy="44.5" rx="13" ry="2" fill="#2e2419" opacity="0.12" />
      <circle cx="24" cy="23" r="20" fill={`url(#face${mood})`} />
      <circle cx="24" cy="23" r="20" fill="none" stroke={ink} strokeOpacity="0.12" />
      {f.cheek && <><ellipse cx="13" cy="28" rx="4" ry="2.6" fill={f.cheek} opacity="0.55" /><ellipse cx="35" cy="28" rx="4" ry="2.6" fill={f.cheek} opacity="0.55" /></>}
      <g stroke={ink} strokeWidth="2.2" strokeLinecap="round" fill="none">
        {mood === 1 && <><path d="M13 16 L19 18.5" /><path d="M35 16 L29 18.5" /><path d="M16 34 Q24 26.5 32 34" /></>}
        {mood === 2 && <path d="M17 33.5 Q24 29.5 31 33.5" />}
        {mood === 3 && <path d="M17.5 32 L30.5 32" />}
        {mood === 4 && <path d="M16 29.5 Q24 37 32 29.5" />}
        {mood === 5 && <><path d="M13.5 21.5 Q17 17 20.5 21.5" /><path d="M27.5 21.5 Q31 17 34.5 21.5" /></>}
      </g>
      {mood === 5
        ? <path d="M14.5 27.5 Q24 41 33.5 27.5 Z" fill={ink} />
        : <><circle cx="17.5" cy={mood === 1 ? 23 : 21.5} r="2.2" fill={ink} /><circle cx="30.5" cy={mood === 1 ? 23 : 21.5} r="2.2" fill={ink} /></>}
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
    <Card id="mood-h" title="Mood" sub="How is today going?" className="md:col-span-2">
      <fieldset className="mt-3">
        <legend className="sr-only">Today's mood</legend>
        <div className="flex justify-between gap-1 sm:justify-start sm:gap-3">
          {MOODS.map((m) => (
            <label key={m.mood} className="group flex w-14 cursor-pointer flex-col items-center gap-1 sm:w-16">
              <input type="radio" name="mood" value={m.mood} checked={cur?.mood === m.mood} onChange={() => setMood(today, m.mood, note)} className="peer sr-only" />
              <span className={`block size-12 rounded-full transition-transform duration-200 group-hover:-translate-y-0.5 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus sm:size-14 ${cur?.mood === m.mood ? 'scale-110' : cur ? 'opacity-55 saturate-50' : ''}`}>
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
