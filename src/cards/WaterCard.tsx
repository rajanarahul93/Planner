import { useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotionConfig, useSpring, useTransform } from 'motion/react'
import { GlassWater, Minus, RotateCcw } from 'lucide-react'
import { entryId, STARTER_HABITS } from '../lib/habits'
import { useActive, useMedia, useToday } from '../lib/hooks'
import { MOON_GLOW, SUN_GLOW } from '../scene/sky'
import { PALETTE, SKY } from '../scene/palette'
import { useStore, type TimeOfDay } from '../store'

// Glass geometry (viewBox 0 0 380 300). Inner walls taper from the rim to the thick base.
const RIM = 86
const IN_TOP = { y: 88, l: 117, r: 243 }
const IN_BOT = { y: 268, l: 128, r: 232 }
const FULL_Y = 104 // water surface when the goal is met; never higher, so the glass can't overflow
const SPOUT = { x: 233, y: 63 } // where the jug's lip sits when tipped
const PIVOT = '318px 96px'
const wallX = (y: number, side: 'l' | 'r') => IN_TOP[side] + ((y - IN_TOP.y) / (IN_BOT.y - IN_TOP.y)) * (IN_BOT[side] - IN_TOP[side])
const surfaceY = (glasses: number, target: number) => IN_BOT.y - (Math.min(glasses, target) / target) * (IN_BOT.y - FULL_Y)

const INNER = `M${IN_TOP.l} ${IN_TOP.y} L${IN_TOP.r} ${IN_TOP.y} L${IN_BOT.r} ${IN_BOT.y - 6} Q${IN_BOT.r} ${IN_BOT.y} ${IN_BOT.r - 8} ${IN_BOT.y} L${IN_BOT.l + 8} ${IN_BOT.y} Q${IN_BOT.l} ${IN_BOT.y} ${IN_BOT.l} ${IN_BOT.y - 6} Z`
const OUTER = 'M110 84 Q110 82 112 82 L248 82 Q250 82 250 84 L238 280 Q237 287 229 287 L131 287 Q123 287 122 280 Z'
// 8 crests of 64px, twice the width the wave slides, so the loop is seamless
const WAVE = (() => {
  let d = 'M100 0'
  for (let x = 100; x < 612; x += 64) d += ` q16 -10 32 0 t32 0`
  return `${d} L612 2 L100 2 Z`
})()

// The card is a wall lit by the window: base colour, the light that spills from the window, and text colours.
const WALL: Record<TimeOfDay, { wall: string; light: string; frame: string; sill: string; ink?: string; soft?: string; over: string }> = {
  dawn: { wall: '#efdccf', light: '#ffe2c4', frame: '#f6e7d8', sill: '#e2c9b3', over: '#1d5f92' },
  day: { wall: '#f2e8d9', light: '#fff9e6', frame: '#f6ecdd', sill: '#e6d3bb', over: '#1d5f92' },
  dusk: { wall: '#e6cbc0', light: '#ffc79e', frame: '#f0d6c6', sill: '#cfae9c', soft: '#54453a', over: '#1d5592' },
  night: { wall: '#272e47', light: '#46578a', frame: '#3f4766', sill: '#363c58', ink: '#eef1fa', soft: '#c5cce2', over: '#8fcdf5' },
}
// Window sits centred behind the glass and the resting jug (x 110–370); the sun or moon rides where it does in the meadow.
const WIN = { x: 100, y: 8, w: 280, h: 232 }
const BODY: Record<TimeOfDay, { x: number; y: number }> = { dawn: { x: 352, y: 74 }, day: { x: 306, y: 44 }, dusk: { x: 134, y: 44 }, night: { x: 332, y: 50 } }

export const wallStyle = (time: TimeOfDay) => {
  const w = WALL[time]
  return {
    background: `radial-gradient(ellipse 75% 62% at 50% 44%, ${w.light} 0%, color-mix(in srgb, ${w.light} 35%, ${w.wall}) 42%, ${w.wall} 78%), ${w.wall}`,
    ...(w.ink && { '--ink': w.ink }), ...(w.soft && { '--ink-soft': w.soft }), color: 'var(--ink)',
  } as React.CSSProperties
}

const BUBBLES = [
  { x: 150, r: 2.2, dur: 3.4, delay: 0 }, { x: 171, r: 1.6, dur: 2.7, delay: 1.1 }, { x: 196, r: 2.6, dur: 3.9, delay: 0.6 },
  { x: 214, r: 1.4, dur: 2.4, delay: 1.9 }, { x: 160, r: 1.2, dur: 2.9, delay: 2.4 }, { x: 205, r: 1.8, dur: 3.1, delay: 0.3 },
]

export function WaterCard({ time }: { time: TimeOfDay }) {
  const { habits, entries, tap, addCount, setArchived, saveHabit } = useStore()
  const today = useToday()
  const root = useRef<HTMLElement>(null)
  const active = useActive(root)
  const habit = habits.find((h) => h.role === 'water')

  return (
    <section ref={root} aria-labelledby="water-h" data-paused={!active}
      className="relative isolate flex flex-col overflow-clip rounded-[28px] p-4 shadow-soft transition-[background] duration-700 col-span-2 md:p-6 xl:row-span-2"
      style={wallStyle(time)}>
      {!habit || habit.archived ? (
        <>
          <h2 id="water-h" className="font-serif text-3xl">Water</h2>
          <div className="grid flex-1 place-items-center py-10 text-center">
            <div className="max-w-xs space-y-3">
              <GlassWater className="mx-auto text-ink-soft" size={36} aria-hidden />
              <p className="text-ink-soft">{habit ? `Your ${habit.name} habit is archived, so there's nothing to fill.` : 'No water habit to fill yet.'}</p>
              <button type="button" className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 font-semibold text-accent-ink shadow-soft"
                onClick={() => habit ? setArchived(habit.id, false) : saveHabit({ ...STARTER_HABITS[0], role: 'water' })}>
                <RotateCcw size={16} aria-hidden /> {habit ? `Restore ${habit.name}` : 'Add a water habit'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <Glass key={habit.id} time={time} name={habit.name} unit={habit.unit || 'glasses'} target={habit.target}
          value={entries[entryId(habit.id, today)]?.value ?? 0}
          onPour={() => tap(habit.id)} onRemove={() => addCount(habit.id, -1)} />
      )}
    </section>
  )
}

function Glass({ time, name, unit, target, value, onPour, onRemove }: {
  time: TimeOfDay; name: string; unit: string; target: number; value: number; onPour: () => void; onRemove: () => void
}) {
  const reduce = useReducedMotionConfig()
  const [pouring, setPouring] = useState(false) // jug tipped
  const [stream, setStream] = useState(false) // water falling
  const jugTimers = useRef<number[]>([])
  const levelTimers = useRef<number[]>([])
  const pourStarted = useRef(0)

  // Level: the spring chases the target; a pour lands ~0.3 s after the tap, when the stream reaches the water.
  const goalY = useMotionValue(surfaceY(value, target))
  const spring = useSpring(goalY, { stiffness: 46, damping: 14 })
  const level = reduce ? goalY : spring
  const amp = useMotionValue(0.3) // wave height; kicked by every change, settles back
  const counter = useTransform(level, (y) => -y)
  const streamScale = useTransform(level, (y) => Math.max(0, (y - SPOUT.y) / (IN_BOT.y - SPOUT.y)))
  const prev = useRef(value)
  useEffect(() => {
    if (value === prev.current) return
    const up = value > prev.current
    prev.current = value
    const y = surfaceY(value, target)
    const land = !reduce && up && Date.now() - pourStarted.current < 1500 ? 280 : 0
    const id = window.setTimeout(() => {
      goalY.set(y)
      if (!reduce) animate(amp, [up ? 1.6 : 1.1, 0.3], { duration: 2.2, ease: 'easeOut' })
    }, land)
    levelTimers.current.push(id)
  }, [value, target, goalY, amp, reduce])
  useEffect(() => () => [...jugTimers.current, ...levelTimers.current].forEach(clearTimeout), [])

  const pour = () => {
    onPour() // counts right away, however fast the taps come
    if (reduce) return
    // another tap while tipped keeps the jug tipped and the stream running a little longer
    jugTimers.current.forEach(clearTimeout)
    pourStarted.current = Date.now()
    setPouring(true)
    jugTimers.current = [
      window.setTimeout(() => setStream(true), pouring ? 0 : 260),
      window.setTimeout(() => setStream(false), 1100),
      window.setTimeout(() => setPouring(false), 1300),
    ]
  }

  const sky = SKY[time]
  const pal = PALETTE[time]
  const w = WALL[time]
  const body = BODY[time]
  const dark = time === 'night' || time === 'dusk'
  const over = value - target
  // Phones draw the glass ~360px wide, so they get fewer, larger marks (2, 4, 6, 8 for a goal of 8).
  const phone = useMedia('(max-width: 639px)')
  const every = phone ? Math.max(2, Math.ceil(target / 4)) : 1
  const marks = Array.from({ length: target }, (_, i) => i + 1).filter((k) => k % every === 0)
  const labelEvery = phone ? every : target <= 8 ? 1 : Math.ceil(target / 6)
  const mark = phone ? { len: 17, w: 2.4, font: 17, gap: 22, dy: 6 } : { len: 13, w: 1.6, font: 10.5, gap: 17, dy: 3.5 }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="water-h" className="font-serif text-3xl">Water</h2>
          <p className="text-[13px] font-medium text-ink-soft">Shares {name} with your habits</p>
        </div>
        <p className="shrink-0 text-right" aria-live="polite">
          <span className="num text-5xl leading-none">{value}</span>
          <span className="ml-1 whitespace-nowrap text-[15px] font-medium text-ink-soft">of {target} {unit}</span>
          {over > 0 && <span className="mt-1 block text-[13px] font-semibold" style={{ color: WALL[time].over }}>+{over} past your goal</span>}
        </p>
      </div>

      <div className="relative mt-2 -mx-4 flex min-h-[240px] flex-1 items-center justify-center md:-mx-6">
        <svg viewBox="40 0 400 300" className="h-full max-h-[540px] w-full max-w-[700px]" role="img"
          aria-label={`A glass, ${Math.min(value, target)} of ${target} ${unit} full`}>
          <defs>
            <linearGradient id="wSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={sky.top} /><stop offset={sky.midAt} stopColor={sky.mid} /><stop offset="1" stopColor={sky.bot} />
            </linearGradient>
            <linearGradient id="wWater" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9ad8f3" stopOpacity="0.85" /><stop offset="1" stopColor="#2f86cf" stopOpacity="0.92" />
            </linearGradient>
            <linearGradient id="wGlass" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0.5" /><stop offset="0.35" stopColor="#fff" stopOpacity="0.12" />
              <stop offset="0.8" stopColor="#fff" stopOpacity="0.08" /><stop offset="1" stopColor="#fff" stopOpacity="0.4" />
            </linearGradient>
            <linearGradient id="wShine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="wStream" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#bfe6fa" /><stop offset="0.5" stopColor="#5fb1e6" /><stop offset="1" stopColor="#9fd6f4" />
            </linearGradient>
            <radialGradient id="wBase" cx="0.5" cy="0.35" r="0.6">
              <stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="1" stopColor="#cfe4ef" stopOpacity="0.25" />
            </radialGradient>
            <clipPath id="wInner"><path d={INNER} /></clipPath>
            <clipPath id="wWin"><rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx="20" /></clipPath>
            {/* same shading as the meadow's sun and moon: lit from the upper left, soft glow */}
            <radialGradient id="wSun" cx="0.38" cy="0.34" r="0.7">
              <stop offset="0" stopColor="#fffdf2" /><stop offset="0.55" stopColor={pal.sun} /><stop offset="1" stopColor={`color-mix(in srgb, ${pal.sun} 80%, #e07a3a)`} />
            </radialGradient>
            <radialGradient id="wSunGlow"><stop offset="0" stopColor={pal.sun} stopOpacity={SUN_GLOW.peak} /><stop offset="1" stopColor={pal.sun} stopOpacity="0" /></radialGradient>
            <radialGradient id="wMoon" cx="0.62" cy="0.35" r="0.75">
              <stop offset="0" stopColor="#fffbea" /><stop offset="0.7" stopColor="#e9e4cf" /><stop offset="1" stopColor="#b9b6a8" />
            </radialGradient>
            <radialGradient id="wMoonGlow"><stop offset="0" stopColor="#dce4ff" stopOpacity={MOON_GLOW.peak} /><stop offset="1" stopColor="#dce4ff" stopOpacity="0" /></radialGradient>
            <clipPath id="wBelow"><rect x="0" y="0" width="380" height="300" /></clipPath>
          </defs>

          {/* window behind the glass, lit by the time of day */}
          <g clipPath="url(#wWin)">
            <rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} fill="url(#wSky)" />
            {time === 'night' && [[128, 34], [176, 22], [214, 58], [262, 30], [372, 96], [118, 104], [360, 160]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.3" fill="#fff" opacity="0.75" />)}
            {time === 'night' ? (
              <g transform={`translate(${body.x} ${body.y})`}>
                <circle r={16 * MOON_GLOW.extent} fill="url(#wMoonGlow)" />
                <circle r="14" fill="url(#wMoon)" />
                <circle cx="-4" cy="3" r="3" fill="#cfc9b4" opacity="0.7" /><circle cx="4" cy="-5" r="1.8" fill="#d6d0bb" opacity="0.7" /><circle cx="2" cy="7" r="1.4" fill="#d6d0bb" opacity="0.6" />
              </g>
            ) : (
              <g transform={`translate(${body.x} ${body.y})`}>
                <circle r={18 * SUN_GLOW.extent} fill="url(#wSunGlow)" />
                <circle r="18" fill="url(#wSun)" />
              </g>
            )}
          </g>
          <g fill={w.frame}>
            <rect x={WIN.x + WIN.w / 2 - 3.5} y={WIN.y} width="7" height={WIN.h} />
            <rect x={WIN.x} y="118" width={WIN.w} height="7" />
          </g>
          <rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx="20" fill="none" stroke={w.frame} strokeWidth="10" />
          {/* sill and the glass's shadow, cast away from the window light */}
          <rect x="40" y="282" width="400" height="18" fill={w.sill} />
          <rect x="40" y="282" width="400" height="2" fill="#fff" opacity="0.35" />
          <ellipse cx="186" cy="288" rx="78" ry="6" fill="#2e2419" opacity="0.16" />

          {/* back of the glass */}
          <path d={OUTER} fill="url(#wGlass)" />

          {/* water, clipped to the inside of the glass */}
          <g clipPath="url(#wInner)">
            <motion.g style={{ y: level }} opacity={value > 0 ? 1 : 0}>
              <rect x="100" y="0" width="160" height="200" fill="url(#wWater)" />
              {/* refraction: everything seen through the water is magnified and shifted */}
              <g clipPath="url(#wBelow)">
                <motion.g style={{ y: counter }}>
                  {/* the window's mullion and bottom frame, magnified around the glass centre and lifted */}
                  {/* the mullion sits behind the glass's right side (x 240); through the water it is pulled in toward the centre */}
                  <rect x={180 + (240 - 180) * 0.74 - 4} y="0" width="8" height="300" fill={w.frame} opacity="0.75" />
                  <rect x={180 + (240 - 180) * 0.74 - 1} y="0" width="2" height="300" fill="#fff" opacity="0.45" />
                  <rect x="100" y="226" width="160" height="12" fill={w.frame} opacity="0.55" />
                  {!reduce && BUBBLES.map((b, i) => (
                    <circle key={i} cx={b.x} cy={262} r={b.r} fill="#fff" opacity="0.8" className="loop svg-box"
                      style={{ animation: `rise ${b.dur}s linear ${b.delay}s infinite` }} />
                  ))}
                </motion.g>
              </g>
              <motion.g className="svg-box" style={{ scaleY: amp, originY: 1 }}>
                <path d={WAVE} fill="#6fc0ec" opacity="0.55" className="loop" style={{ animation: 'wave 4.2s linear infinite reverse' }} transform="translate(0 -3)" />
                <path d={WAVE} fill="#a6dcf5" className="loop" style={{ animation: 'wave 2.8s linear infinite' }} />
              </motion.g>
              <ellipse cx="180" cy="1" rx="66" ry="3.2" fill="#d5f1fc" opacity="0.75" />
              {value > 0 && (
                <g>
                  <g className="loop svg-box" style={{ animation: 'bob 3.2s ease-in-out infinite' }}>
                    <Ice x={154} y={1} rot={-12} />
                  </g>
                  <g className="loop svg-box" style={{ animation: 'bob 3.9s ease-in-out -1.4s infinite' }}>
                    <Ice x={194} y={3} rot={14} s={0.85} />
                  </g>
                </g>
              )}
              {stream && <g className="loop svg-box" style={{ animation: 'splash 0.5s ease-out infinite' }}>
                {[-7, 0, 6].map((dx, i) => <circle key={i} cx={SPOUT.x + dx} cy={-3 - i} r={1.8} fill="#cbeefc" />)}
              </g>}
            </motion.g>
            {/* measurement marks, one per glass */}
            {marks.map((k) => {
              const y = surfaceY(k, target)
              const x = wallX(y, 'l')
              return (
                <g key={k} opacity={0.9}>
                  <line x1={x + 1} x2={x + (phone || k % 2 === 0 || target <= 8 ? mark.len : 8)} y1={y + 0.9} y2={y + 0.9} stroke="#24506b" strokeOpacity="0.35" strokeWidth={mark.w} strokeLinecap="round" />
                  <line x1={x + 1} x2={x + (phone || k % 2 === 0 || target <= 8 ? mark.len : 8)} y1={y} y2={y} stroke="#fff" strokeWidth={mark.w} strokeLinecap="round" />
                  {/* dark figure on a white halo: readable over the sky, the night window and the water */}
                  {k % labelEvery === 0 && <text x={x + mark.gap} y={y + mark.dy} fontSize={mark.font} fontWeight="700" fill="#173e57" stroke="#fff" strokeWidth={phone ? 4 : 3} strokeOpacity="0.92" paintOrder="stroke" strokeLinejoin="round" style={{ fontVariantNumeric: 'lining-nums' }}>{k}</text>}
                </g>
              )
            })}
          </g>

          {/* stream from the jug to the surface */}
          <motion.g initial={false} animate={{ opacity: stream ? 1 : 0, scaleX: stream ? 1 : 0.2 }} transition={{ duration: 0.18 }}
            className="svg-box" style={{ originX: 0.5 }}>
            <motion.rect x={SPOUT.x - 3.5} y={SPOUT.y} width="7" height={IN_BOT.y - SPOUT.y} rx="3.5" fill="url(#wStream)"
              className="svg-box" style={{ scaleY: streamScale, originY: 0 }} />
            <rect x={SPOUT.x - 1} y={SPOUT.y + 4} width="1.6" height="22" fill="#fff" opacity="0.8" className="loop" style={{ animation: 'shimmer 0.6s ease-in-out infinite' }} />
          </motion.g>

          {/* front of the glass: thick walls, base lens, rim and highlights */}
          <path d={`M110 84 L117 88 L128 262 L122 280 Z`} fill="#fff" opacity="0.38" />
          <path d={`M250 84 L243 88 L232 262 L238 280 Z`} fill="#fff" opacity="0.3" />
          <path d="M128 268 L232 268 L237 280 Q236 286 229 286 L131 286 Q124 286 123 280 Z" fill="url(#wBase)" />
          <ellipse cx="180" cy="276" rx="34" ry="3" fill="#fff" opacity="0.7" />
          <path d={OUTER} fill="none" stroke="#fff" strokeWidth="2" opacity="0.95" />
          <path d={OUTER} fill="none" stroke={dark ? '#0d1a2c' : '#4f7c99'} strokeWidth="1" opacity="0.35" />
          <ellipse cx="180" cy={RIM - 3} rx="69" ry="3.5" fill="none" stroke="#fff" strokeWidth="1.6" opacity="0.9" />
          <path d="M124 100 L133 250" stroke="url(#wShine)" strokeWidth="6" strokeLinecap="round" opacity="0.85" />
          <path d="M138 104 L141 150" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
          <path d="M236 108 L229 230" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.5" />

          {/* rests on the sill, lifts and tips around its handle to pour */}
          <g style={{ transformBox: 'view-box', transformOrigin: PIVOT, transition: 'transform 380ms cubic-bezier(.3,.7,.3,1)',
            transform: pouring ? 'translate(0px, 0px) rotate(-42deg)' : 'translate(4px, 160px) rotate(0deg)' }}>
            <Jug dark={dark} />
          </g>
        </svg>
      </div>

      <div className="mt-3 flex items-center justify-center gap-3">
        <button type="button" onClick={onRemove} disabled={value === 0} aria-label={`Remove a ${unit.replace(/e?s$/, '')}`} title="Remove one"
          className="grid size-12 place-items-center rounded-full bg-paper-2 text-[#2e2419] shadow-soft transition-transform active:scale-95 disabled:opacity-40">
          <Minus size={20} aria-hidden />
        </button>
        <button type="button" onClick={pour}
          className="flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[16px] font-semibold text-accent-ink shadow-soft transition-transform active:scale-[0.97]">
          <GlassWater size={20} aria-hidden /> Pour a glass
        </button>
      </div>
    </>
  )
}

function Ice({ x, y, rot, s = 1 }: { x: number; y: number; rot: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <rect x="-11" y="-10" width="22" height="20" rx="5" fill="#f2fbff" fillOpacity="0.55" stroke="#fff" strokeWidth="1.4" />
      <path d="M-6 -6 L3 -6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity="0.9" />
      <rect x="-5" y="0" width="10" height="5" rx="2" fill="#bfe3f5" opacity="0.6" />
    </g>
  )
}

function Jug({ dark }: { dark: boolean }) {
  const body = dark ? '#d7c8bd' : '#f4ece2'
  return (
    <g>
      {/* handle */}
      <path d="M334 34 Q366 36 362 66 Q358 96 336 100" fill="none" stroke={body} strokeWidth="10" strokeLinecap="round" />
      <path d="M334 34 Q366 36 362 66 Q358 96 336 100" fill="none" stroke="#2e2419" strokeOpacity="0.15" strokeWidth="10" strokeLinecap="round" transform="translate(1.5 1.5)" />
      {/* body with a lip that juts out to the left */}
      <path d="M268 14 Q276 12 286 18 L330 18 Q336 18 336 26 L336 34 Q348 70 340 112 Q338 122 326 122 L292 122 Q280 122 278 112 Q270 70 284 36 Q282 28 274 24 Q266 20 268 14 Z"
        fill={body} />
      <path d="M284 40 Q276 72 283 110 Q286 118 296 118 L306 118 Q292 80 300 40 Z" fill="#2e2419" opacity="0.08" />
      <path d="M326 30 Q338 70 330 112" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.7" fill="none" />
      {/* water in the jug and a painted band */}
      <path d="M281 70 Q308 74 337 70 Q340 92 336 110 Q334 118 326 118 L292 118 Q283 118 282 110 Q279 90 281 70 Z" fill="#5fb1e6" opacity="0.28" />
      <path d="M283 54 Q310 59 337 54" stroke="#e8836a" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.8" />
      <path d="M268 14 Q276 12 286 18 L330 18 Q336 18 336 26 L336 34 Q348 70 340 112 Q338 122 326 122 L292 122 Q280 122 278 112 Q270 70 284 36 Q282 28 274 24 Q266 20 268 14 Z"
        fill="none" stroke="#2e2419" strokeOpacity="0.28" strokeWidth="1.4" />
    </g>
  )
}
