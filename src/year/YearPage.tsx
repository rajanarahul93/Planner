import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { BookOpen, ChevronLeft, ChevronRight, NotebookPen, Sprout, Timer, Trophy } from 'lucide-react'
import { Face } from '../cards/DayCards'
import { addDays, parseDay, type DayKey } from '../lib/day'
import { goal, valueOn } from '../lib/habits'
import { useActive, useNow, useToday } from '../lib/hooks'
import { minutesOn, pagesOn } from '../lib/review'
import { MOODS } from '../lib/wellbeing'
import { firstYear, growTree, TREE_DAYS, yearStats, type YearDay } from '../lib/year'
import { paletteTransition, paletteVars, SKY, skyCss, timeFromClock } from '../scene/palette'
import { useStore, type TimeOfDay } from '../store'

const TREE = growTree()
const v = (k: string) => `var(--m-${k})`
const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'short' }))
const LEVELS = ['#ebe2cf', '#d3e6bd', '#a8cf86', '#76ae59', '#4b8a3e']
const level = (x: YearDay) => (x.done ? 1 + Math.min(3, Math.floor((x.done / x.total) * 4 - 1e-9)) : 0)
const longDay = (d: DayKey) => parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`)
// where the sun (or moon at night) sits in the 800×600 scene
const BODY: Record<TimeOfDay, [number, number]> = { dawn: [655, 300], day: [600, 110], dusk: [140, 300], night: [620, 120] }

/* ---------------- the scene ---------------- */
function Scene({ shown, time, year }: { shown: number; time: TimeOfDay; year: number }) {
  const root = useRef<HTMLDivElement>(null)
  const active = useActive(root)
  const n = Math.min(shown, TREE_DAYS)
  const scale = 0.42 + 0.7 * Math.sqrt(n / TREE_DAYS)
  const budSize = Math.min(1.8, 1 / Math.sqrt(scale)) // leaves stay readable on a young tree
  const buds = TREE.buds.filter((b) => b.at <= n)
  const blossoms = buds.filter((b) => b.kind === 'blossom').length
  const [bx, by] = BODY[time]
  const label = n === 0 ? `A bare sapling: no days shown up in ${year} yet.`
    : `Your tree for ${year}: ${shown} ${shown === 1 ? 'day' : 'days'} shown up, ${buds.length - blossoms} ${buds.length - blossoms === 1 ? 'leaf' : 'leaves'}${blossoms ? ` and ${blossoms} blossoms` : ''}.`
  return (
    <div ref={root} role="img" aria-label={label} data-paused={!active}
      className="relative isolate h-[380px] overflow-clip rounded-[28px] shadow-lift md:h-[540px]"
      style={{ ...paletteVars(time), transition: paletteTransition } as CSSProperties}>
      {(Object.keys(SKY) as TimeOfDay[]).map((t) => (
        <div key={t} aria-hidden className="absolute inset-0 transition-opacity duration-[1400ms]" style={{ background: skyCss(SKY[t]), opacity: t === time ? 1 : 0 }} />
      ))}
      {[{ top: '30%', w: 120, d: 90, o: 0.55 }, { top: '42%', w: 84, d: 70, o: 0.1 }].map((c, i) => (
        <div key={i} aria-hidden className="loop absolute left-0" style={{ top: c.top, width: c.w, animation: `drift ${c.d}s linear ${-c.d * c.o}s infinite` }}>
          <svg viewBox="0 0 200 80" className="w-full"><path d="M22 70 C2 70 4 44 26 46 C24 24 54 18 64 34 C70 10 112 6 120 32 C132 16 164 22 160 44 C186 42 194 70 172 70 Z" style={{ fill: v('cloud') }} opacity="0.9" /></svg>
        </div>
      ))}
      <svg aria-hidden viewBox="0 0 800 600" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full">
        <defs>
          <radialGradient id="yGlow"><stop offset="0" style={{ stopColor: v('sun') }} stopOpacity="0.55" /><stop offset="1" style={{ stopColor: v('sun') }} stopOpacity="0" /></radialGradient>
          <radialGradient id="yMoon" cx="0.62" cy="0.35" r="0.75"><stop offset="0" stopColor="#fffbea" /><stop offset="0.7" stopColor="#e9e4cf" /><stop offset="1" stopColor="#b9b6a8" /></radialGradient>
          <radialGradient id="yFly"><stop offset="0" stopColor="#fff6c0" /><stop offset="1" stopColor="#fff6c0" stopOpacity="0" /></radialGradient>
          <linearGradient id="yFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: v('far1') }} /><stop offset="1" style={{ stopColor: v('far2') }} /></linearGradient>
          <linearGradient id="yMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: v('mid1') }} /><stop offset="1" style={{ stopColor: v('mid2') }} /></linearGradient>
          <linearGradient id="yNear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: v('near1') }} /><stop offset="1" style={{ stopColor: v('near2') }} /></linearGradient>
          <linearGradient id="yWashL" x1="0" x2="1"><stop offset="0" style={{ stopColor: v('shade') }} stopOpacity="0.9" /><stop offset="0.7" style={{ stopColor: v('shade') }} stopOpacity="0" /></linearGradient>
          <linearGradient id="yWashR" x1="1" x2="0"><stop offset="0" style={{ stopColor: v('shade') }} stopOpacity="0.9" /><stop offset="0.7" style={{ stopColor: v('shade') }} stopOpacity="0" /></linearGradient>
        </defs>
        {/* stars, then the sun or moon gliding to its place for this time of day */}
        <g style={{ opacity: v('stars') }}>
          {Array.from({ length: 26 }, (_, i) => {
            const r = (k: number) => { const x = Math.sin((i + k) * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
            return <circle key={i} cx={r(0) * 800} cy={10 + r(50) * 300} r={0.8 + r(99) * 1.4} fill="#fff8e6" className="loop" style={{ animation: `twinkle ${2 + r(7) * 3}s ease-in-out ${-r(3) * 4}s infinite` }} />
          })}
        </g>
        <g style={{ transform: `translate(${bx}px, ${by}px)`, transition: 'transform 1.6s cubic-bezier(.3,.7,.2,1)' }}>
          <circle r="80" fill="url(#yGlow)" style={{ opacity: time === 'night' ? 0 : 1, transition: 'opacity 1.2s' }} />
          <circle r="26" style={{ fill: v('sun'), opacity: time === 'night' ? 0 : 1, transition: 'opacity 1.2s' }} />
          <g style={{ opacity: time === 'night' ? 1 : 0, transition: 'opacity 1.2s' }}>
            <circle r="60" fill="#dce4ff" opacity="0.12" />
            <circle r="20" fill="url(#yMoon)" /><circle cx="-6" cy="4" r="4" fill="#cfc9b4" opacity="0.7" /><circle cx="6" cy="-7" r="2.6" fill="#d6d0bb" opacity="0.7" />
          </g>
        </g>
        {/* hills, lit from the same side as the meadow */}
        {[['M0 410 C150 370 300 392 430 380 S680 344 800 372 L800 600 L0 600 Z', 'yFar'], ['M0 470 C140 440 250 452 330 470 L330 600 L0 600 Z M800 455 C700 430 560 444 470 470 L470 600 L800 600 Z', 'yMid'],
          ['M0 530 C110 500 250 474 400 470 C550 466 690 496 800 522 L800 600 L0 600 Z', 'yNear']].map(([d, id]) => (
          <g key={id}>
            <path d={d} fill={`url(#${id})`} />
            <path d={d} fill="url(#yWashL)" style={{ opacity: v('shadeL') }} />
            <path d={d} fill="url(#yWashR)" style={{ opacity: v('shadeR') }} />
            <path d={d} fill="none" style={{ stroke: v('rim') }} strokeWidth="2.5" strokeOpacity="0.28" />
          </g>
        ))}
        {[150, 250, 560, 660, 720].map((x, i) => (
          <path key={x} d={`M${x} ${508 + (i % 2) * 14} q3 -14 6 0 q4 -18 7 0 q3 -12 6 0`} fill="none" style={{ stroke: v('leaf') }} strokeWidth="2.5" strokeLinecap="round" />
        ))}
        <ellipse cx="404" cy="474" rx={40 + 150 * scale} ry={5 + 9 * scale} style={{ fill: v('shade') }} opacity="0.28" />

        {/* the tree */}
        <g transform={`translate(400 472) scale(${scale})`}>
          <g className="loop svg-box" style={{ animation: 'sway-soft 9s ease-in-out infinite', transformOrigin: '50% 100%' }}>
            {TREE.branches.filter((b) => b.at <= n).map((b) => {
              const fresh = b.at === n && n > 0
              const line = { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 }
              return (
                <g key={b.id}>
                  <motion.line {...line} style={{ stroke: v('trunk') }} strokeWidth={b.w} strokeLinecap="round"
                    initial={fresh ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: 'easeOut' }} />
                  <line x1={b.x1 + b.w * 0.18} y1={b.y1} x2={b.x2 + b.w * 0.18} y2={b.y2} style={{ stroke: v('rim'), opacity: `calc(${v('hlR')} * 0.35)` }} strokeWidth={b.w * 0.22} strokeLinecap="round" />
                  <line x1={b.x1 - b.w * 0.18} y1={b.y1} x2={b.x2 - b.w * 0.18} y2={b.y2} style={{ stroke: v('rim'), opacity: `calc(${v('hlL')} * 0.35)` }} strokeWidth={b.w * 0.22} strokeLinecap="round" />
                </g>
              )
            })}
            {buds.map((b, i) => {
              const fresh = b.at === n
              const body = b.kind === 'leaf'
                ? <ellipse rx={b.r} ry={b.r * 0.55} transform={`rotate(${b.rot})`} style={{ fill: `color-mix(in srgb, ${v('tree1')} ${Math.round(b.tone * 100)}%, ${v('tree2')})` }} />
                : <g transform={`rotate(${b.rot})`}>
                    {[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={Math.cos((a * Math.PI) / 180) * b.r * 0.62} cy={Math.sin((a * Math.PI) / 180) * b.r * 0.62} r={b.r * 0.55}
                      style={{ fill: `color-mix(in srgb, ${b.tone > 0.5 ? '#f6b3c5' : '#fbd9e2'} 80%, ${v('far1')})` }} />)}
                    <circle r={b.r * 0.32} style={{ fill: `color-mix(in srgb, #f6cf72 85%, ${v('far1')})` }} />
                  </g>
              return (
                <g key={i} transform={`translate(${b.x} ${b.y}) scale(${budSize})`}>
                  <motion.g initial={fresh ? { opacity: 0, scale: 0.2 } : false} animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: fresh ? 0.9 : 0, type: 'spring', stiffness: 120, damping: 11 }} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
                    {body}
                  </motion.g>
                </g>
              )
            })}
          </g>
        </g>
        {/* fireflies come out at dusk and night */}
        <g style={{ opacity: v('windows') }}>
          {[[300, 440, 0], [520, 420, 1.3], [460, 360, 2.4], [250, 380, 3.1], [580, 470, 0.7], [350, 330, 1.9]].map(([x, y, dl], i) => (
            <circle key={i} cx={x} cy={y} r="9" fill="url(#yFly)" className="loop" style={{ animation: `float ${5 + i % 3}s ease-in-out ${-dl}s infinite, twinkle 3s ease-in-out ${-dl}s infinite` }} />
          ))}
        </g>
      </svg>
    </div>
  )
}

/* ---------------- the 365-day grid ---------------- */
function DayGrid({ days, year, today, selected, onSelect, onHover }: { days: YearDay[]; year: number; today: DayKey; selected: DayKey; onSelect: (d: DayKey) => void; onHover: (d: DayKey | null) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const byDay = new Map(days.map((x) => [x.day, x]))
  // keyboard moves: keep focus on the selected day once it renders
  useEffect(() => { if (ref.current?.contains(document.activeElement)) ref.current.querySelector<HTMLElement>(`[data-day="${selected}"]`)?.focus() }, [selected])
  const move = (e: KeyboardEvent) => {
    const [y, m, d] = selected.split('-').map(Number)
    const inMonth = (mm: number) => new Date(y, mm, 0).getDate()
    const to: Record<string, () => DayKey> = {
      ArrowLeft: () => addDays(selected, -1), ArrowRight: () => addDays(selected, 1),
      ArrowUp: () => (m > 1 ? `${y}-${String(m - 1).padStart(2, '0')}-${String(Math.min(d, inMonth(m - 1))).padStart(2, '0')}` : selected),
      ArrowDown: () => (m < 12 ? `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(d, inMonth(m + 1))).padStart(2, '0')}` : selected),
      Home: () => `${y}-${String(m).padStart(2, '0')}-01`, End: () => `${y}-${String(m).padStart(2, '0')}-${inMonth(m)}`,
    }
    if (!to[e.key]) return
    e.preventDefault()
    const next = to[e.key]()
    if (!byDay.has(next)) return
    onSelect(next)
  }
  return (
    <div ref={ref} role="group" aria-label={`Days of ${year}. Use the arrow keys to move between days.`} onKeyDown={move} onMouseLeave={() => onHover(null)} className="space-y-[3px]">
      {MONTHS.map((name, m) => {
        const count = new Date(year, m + 1, 0).getDate()
        return (
          <div key={m} className="grid grid-cols-[2.2rem_repeat(31,minmax(0,1fr))] items-center gap-[2px] sm:gap-[3px]">
            <span aria-hidden className="text-[11px] font-semibold text-ink-soft">{name}</span>
            {Array.from({ length: count }, (_, i) => {
              const day = `${year}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`
              const x = byDay.get(day)!
              const future = day > today
              const lv = level(x)
              return (
                <button key={day} type="button" data-day={day} tabIndex={day === selected ? 0 : -1}
                  aria-label={`${longDay(day)}: ${future ? 'still to come' : x.done ? `${x.done} of ${x.total} habits` : 'no habits done'}`}
                  aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
                  onClick={() => onSelect(day)} onFocus={() => onSelect(day)} onMouseEnter={() => onHover(day)}
                  className={`relative aspect-square rounded-[3px] outline-offset-1 transition-transform hover:scale-125 ${day === selected ? 'z-10 scale-125 shadow-[0_0_0_2px_#2e2419]' : ''} ${day === today && day !== selected ? 'shadow-[0_0_0_1.5px_#b4552c]' : ''}`}
                  style={{ background: future ? 'transparent' : LEVELS[lv], boxShadow: future ? 'inset 0 0 0 1px #e4d9c4' : undefined }}>
                  {x.done > 0 && x.done === x.total && <span aria-hidden className="absolute inset-[30%] rounded-full bg-white/85" />}
                </button>
              )
            })}
          </div>
        )
      })}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-ink-soft">
        <span className="flex items-center gap-1">Less {LEVELS.map((c) => <span key={c} aria-hidden className="size-3 rounded-[3px]" style={{ background: c }} />)} More</span>
        <span className="flex items-center gap-1"><span aria-hidden className="relative size-3 rounded-[3px]" style={{ background: LEVELS[4] }}><span className="absolute inset-[30%] rounded-full bg-white/85" /></span> Every habit done</span>
      </div>
    </div>
  )
}

function DayDetail({ day, today, onStep, first, last }: { day: DayKey; today: DayKey; onStep: (n: number) => void; first: boolean; last: boolean }) {
  const s = useStore()
  const now = Date.now()
  const done = s.habits.filter((h) => valueOn(h, day, s.entries, s.timers, now) >= goal(h))
  const pages = pagesOn(s.books, day)
  const minutes = minutesOn(s, day, now)
  const mood = s.moods[day] ? MOODS[s.moods[day].mood - 1] : null
  const wrote = !!s.journal[day]?.text?.trim()
  const future = day > today
  const quiet = !done.length && !pages && !minutes && !mood && !wrote
  return (
    <div aria-live="polite" className="mt-4 flex items-start gap-2 rounded-2xl bg-paper-2/60 p-3">
      <button type="button" onClick={() => onStep(-1)} disabled={first} aria-label="Previous day" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/70 disabled:opacity-30"><ChevronLeft size={20} aria-hidden /></button>
      <div className="min-w-0 flex-1 py-1.5">
        <p className="font-semibold">{longDay(day)}{day === today && <span className="ml-1.5 rounded-full bg-accent/15 px-2 py-0.5 align-middle text-xs font-semibold text-accent">Today</span>}</p>
        {future ? <p className="text-sm text-ink-soft">Still to come.</p>
          : quiet ? <p className="text-sm text-ink-soft">A rest day. Nothing logged, and that's alright.</p>
          : (
            <>
              {done.length > 0 && <ul className="mt-1.5 flex flex-wrap gap-1.5">{done.map((h) => <li key={h.id} className="rounded-full bg-[#dcebcb] px-2.5 py-0.5 text-sm">{h.name}</li>)}</ul>}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                {pages > 0 && <span>{pages} pages</span>}
                {minutes > 0 && <span>{hm(minutes)} active</span>}
                {wrote && <span>Wrote in the journal</span>}
                {mood && <span className="flex items-center gap-1"><span className="block size-5"><Face mood={mood.mood} /></span>{mood.label}</span>}
              </p>
            </>
          )}
      </div>
      <button type="button" onClick={() => onStep(1)} disabled={last} aria-label="Next day" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/70 disabled:opacity-30"><ChevronRight size={20} aria-hidden /></button>
    </div>
  )
}

export default function YearPage() {
  const today = useToday()
  const now = useNow(60_000)
  const s = useStore()
  const current = Number(today.slice(0, 4))
  const earliest = firstYear(s, current)
  const [params, setParams] = useSearchParams()
  const asked = Number(params.get('year'))
  const year = asked >= earliest && asked <= current ? asked : current
  const setYear = (y: number) => setParams(y === current ? {} : { year: String(y) })
  const stats = useMemo(() => yearStats(s, year, today), [s.habits, s.entries, s.timers, s.books, s.journal, year, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const fallback = year === current ? today : `${year}-12-31`
  const [picked, setPicked] = useState<{ year: number; day: DayKey } | null>(null)
  const [hover, setHover] = useState<DayKey | null>(null)
  const selected = picked?.year === year ? picked.day : fallback
  const select = (day: DayKey) => setPicked({ year, day })
  const time = s.settings.time === 'auto' ? timeFromClock(new Date(now)) : s.settings.time
  const lived = stats.days.filter((x) => x.day <= today).length
  const totals = [
    { icon: Sprout, label: 'Days shown up', value: `${stats.shown}`, sub: `of ${lived}${lived < stats.days.length ? ' so far' : ''}`, tint: '#e6f1dc' },
    { icon: BookOpen, label: 'Pages read', value: stats.pages.toLocaleString(), tint: '#fbefe0' },
    { icon: Timer, label: 'Active time', value: hm(stats.minutes), tint: '#f3ecfa' },
    { icon: NotebookPen, label: 'Journal entries', value: `${stats.journal}`, tint: '#f9e6e1' },
    { icon: Trophy, label: 'Books finished', value: `${stats.books}`, tint: '#eef1fb' },
  ]

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Your year</h1>
          <p className="text-ink-soft">One leaf or blossom for every day you complete a habit.</p>
        </div>
        <div role="group" aria-label="Year" className="flex items-center rounded-full bg-card p-1 shadow-soft">
          <button type="button" onClick={() => setYear(year - 1)} disabled={year <= earliest} aria-label={`Show ${year - 1}`} className="grid size-11 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-30"><ChevronLeft size={20} aria-hidden /></button>
          <span className="num min-w-16 text-center text-lg font-semibold" aria-live="polite">{year}</span>
          <button type="button" onClick={() => setYear(year + 1)} disabled={year >= current} aria-label={`Show ${year + 1}`} className="grid size-11 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-30"><ChevronRight size={20} aria-hidden /></button>
        </div>
      </header>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <section aria-labelledby="tree-h" className="relative">
          <h2 id="tree-h" className="sr-only">Your tree</h2>
          <Scene shown={stats.shown} time={time} year={year} />
          <div className="pointer-events-none absolute inset-x-0 top-0 p-5 md:p-7" style={{ ...paletteVars(time), textShadow: `0 0 18px color-mix(in srgb, var(--m-halo) 70%, transparent)` } as CSSProperties}>
            <p className="num font-display text-5xl leading-none md:text-6xl" style={{ color: `var(--m-ink)` }}>{stats.shown}</p>
            <p className="mt-1 font-semibold" style={{ color: `var(--m-inkSoft)` }}>
              {stats.shown === 0 ? (year === current ? 'A bare sapling, ready when you are' : `Nothing logged in ${year}`)
                : stats.shown >= TREE_DAYS ? 'days shown up. Full blossom.' : `${stats.shown === 1 ? 'day' : 'days'} shown up`}
            </p>
          </div>
          {stats.shown === 0 && year === current && (
            <p className="absolute inset-x-4 bottom-4 rounded-2xl bg-card/90 p-3 text-center text-sm shadow-soft backdrop-blur md:inset-x-auto md:right-5 md:left-5">
              Complete any habit today and your tree puts out its first leaf.
            </p>
          )}
        </section>

        <section aria-labelledby="days-h" className="rounded-[28px] bg-card p-4 shadow-soft md:p-6">
          <h2 id="days-h" className="font-serif text-2xl">{year}, day by day</h2>
          <p className="mb-3 text-sm text-ink-soft">Shaded by how many of your habits you completed.</p>
          <DayGrid days={stats.days} year={year} today={today} selected={selected} onSelect={select} onHover={setHover} />
          <DayDetail day={hover ?? selected} today={today} first={selected.endsWith('-01-01')} last={selected.endsWith('-12-31')}
            onStep={(n) => { setHover(null); select(addDays(selected, n)) }} />
        </section>
      </div>

      <section aria-labelledby="totals-h">
        <h2 id="totals-h" className="sr-only">{year} in totals</h2>
        <ul className="grid grid-cols-2 gap-2 md:grid-cols-5 md:gap-3">
          {totals.map(({ icon: Icon, label, value, sub, tint }) => (
            <li key={label} className="flex items-center gap-3 rounded-2xl p-3 shadow-[inset_1px_1px_0_#fff] md:p-4 [&:first-child]:col-span-2 md:[&:first-child]:col-span-1" style={{ background: tint }}>
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/70"><Icon size={19} aria-hidden /></span>
              <span><span className="num block text-xl font-semibold leading-tight">{value}{sub && <span className="ml-1 text-sm font-normal text-ink-soft">{sub}</span>}</span><span className="block text-sm text-ink-soft">{label}</span></span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
