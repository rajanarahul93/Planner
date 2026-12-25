import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion, useMotionValue, useReducedMotionConfig, useSpring, useTransform, type MotionValue } from 'motion/react'
import { Moon, Sparkles, Flame, Sun, Sunrise, Sunset, Sprout } from 'lucide-react'
import { useActive } from '../lib/hooks'
import type { TimeOfDay } from '../store'
import { paletteTransition, paletteVars, registerPaletteVars, SKY, skyCss } from './palette'
import { Plant } from './Plant'
import { arcPoint, layoutPlants, MOON_GLOW, placeBalloon, placeBody, sunRadius, SUN_GLOW, VB, type Rect } from './sky'

registerPaletteVars()

const v = (k: string) => `var(--m-${k})`
const TIMES: { t: TimeOfDay; label: string; Icon: typeof Sun }[] = [
  { t: 'dawn', label: 'Dawn', Icon: Sunrise }, { t: 'day', label: 'Day', Icon: Sun },
  { t: 'dusk', label: 'Dusk', Icon: Sunset }, { t: 'night', label: 'Night', Icon: Moon },
]
// Preferred angle of the visible body (0 = straight up): the sun by day, the moon at night.
// The solver in sky.ts nudges it until it clears the header. The sun travels right → left.
const PREF: Record<TimeOfDay, number> = { dawn: 66, day: 26, dusk: -70, night: 52 }
const BALLOON = { w: 64, h: 86 } // art units

/* ---------------- parallax ---------------- */
const Pointer = createContext<{ x: MotionValue<number>; y: MotionValue<number> } | null>(null)

function Layer({ depth, children, className = '' }: { depth: number; children: ReactNode; className?: string }) {
  const p = useContext(Pointer)!
  const x = useTransform(p.x, (n) => n * -depth)
  const y = useTransform(p.y, (n) => n * -depth * 0.5)
  return <motion.div aria-hidden className={`pointer-events-none absolute -inset-4 ${className}`} style={{ x, y }}>{children}</motion.div>
}

const Art = ({ children }: { children: ReactNode }) => (
  <svg viewBox={`0 0 ${VB.w} ${VB.h}`} preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" overflow="visible">{children}</svg>
)

/* ---------------- sky pieces ---------------- */
const rand = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
const STARS = Array.from({ length: 34 }, (_, i) => ({ x: rand(i) * 1600, y: 10 + rand(i + 50) * 260, r: 0.8 + rand(i + 99) * 1.6, d: 2 + rand(i + 7) * 3.5 }))

function Stars() {
  return (
    <Art>
      <g style={{ opacity: v('stars') }}>
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fff8e6" className="loop"
            style={{ animation: `twinkle ${s.d}s ease-in-out ${-s.d * rand(i + 3)}s infinite` }} />
        ))}
      </g>
    </Art>
  )
}

/** Target sun angle + arc height for this time, with the visible body clear of the header rects. */
const skyTarget = (time: TimeOfDay, size: { w: number; h: number }, keep: Rect[]) => {
  const sol = placeBody(PREF[time], size.w, size.h, keep)
  // at night the moon is the visible body; it rides 180° from the sun
  return { sunAngle: time === 'night' ? sol.a - 180 : sol.a, k: sol.k, body: arcPoint(sol.a, sol.k, size.w, size.h) }
}

function SunMoon({ time, size, target }: { time: TimeOfDay; size: { w: number; h: number }; target: { sunAngle: number; k: number } }) {
  const cur = useRef({ a: target.sunAngle, time })
  const angle = useMotionValue(target.sunAngle)
  const kv = useMotionValue(target.k)
  const spring = useSpring(angle, { stiffness: 26, damping: 14 })
  const kSpring = useSpring(kv, { stiffness: 40, damping: 16 })
  useEffect(() => {
    const c = cur.current
    // a new time of day always travels the same way round the sky; a re-fit (e.g. resize) takes the short way
    const back = (((c.a - target.sunAngle) % 360) + 360) % 360
    c.a = c.time !== time ? c.a - back : c.a - (back > 180 ? back - 360 : back)
    c.time = time
    angle.set(c.a)
    kv.set(target.k)
  }, [time, target.sunAngle, target.k, angle, kv])

  const W = useMotionValue(size.w)
  const H = useMotionValue(size.h)
  useEffect(() => { W.set(size.w); H.set(size.h) }, [size, W, H])
  const arc = (off: number, axis: 'x' | 'y') =>
    useTransform([spring, kSpring, W, H], ([a, k, w, h]: number[]) => arcPoint(a + off, k, w, h)[axis])
  const sun = { x: arc(0, 'x'), y: arc(0, 'y') }
  const moon = { x: arc(180, 'x'), y: arc(180, 'y') }
  const R = sunRadius(size.w, size.h)
  const glow = (g: { peak: number; extent: number }, c: string) => ({
    width: R * g.extent * 2, height: R * g.extent * 2, left: -R * g.extent, top: -R * g.extent,
    background: `radial-gradient(circle closest-side, color-mix(in srgb, ${c} ${g.peak * 100}%, transparent) 0%, transparent 100%)`,
  })

  return (
    <>
      <motion.div data-body="sun" className="absolute left-0 top-0" style={{ x: sun.x, y: sun.y }}>
        <div className="absolute rounded-full" style={glow(SUN_GLOW, v('sun'))} />
        <div data-disc className="absolute rounded-full" style={{ width: R * 2, height: R * 2, left: -R, top: -R, background: `radial-gradient(circle at 38% 34%, #fffdf2 0%, ${v('sun')} 55%, color-mix(in srgb, ${v('sun')} 80%, #e07a3a) 100%)` }} />
      </motion.div>
      <motion.div data-body="moon" className="absolute left-0 top-0" style={{ x: moon.x, y: moon.y }}>
        <div className="absolute rounded-full" style={glow(MOON_GLOW, '#dce4ff')} />
        <svg data-disc className="absolute" width={R * 1.7} height={R * 1.7} style={{ left: -R * 0.85, top: -R * 0.85 }} viewBox="-10 -10 20 20">
          <defs>
            <radialGradient id="moonBody" cx="0.62" cy="0.35" r="0.75">
              <stop offset="0" stopColor="#fffbea" /><stop offset="0.7" stopColor="#e9e4cf" /><stop offset="1" stopColor="#b9b6a8" />
            </radialGradient>
          </defs>
          <circle r="10" fill="url(#moonBody)" />
          <circle cx="-3" cy="2" r="2.2" fill="#cfc9b4" opacity="0.7" />
          <circle cx="3" cy="-3.5" r="1.3" fill="#d6d0bb" opacity="0.7" />
          <circle cx="1.5" cy="5" r="1" fill="#d6d0bb" opacity="0.6" />
        </svg>
      </motion.div>
    </>
  )
}

const CLOUDS = [
  { top: '7%', w: 190, d: 84, o: 0.0 }, { top: '19%', w: 130, d: 66, o: 0.35 }, { top: '30%', w: 220, d: 90, o: 0.62 },
  { top: '12%', w: 110, d: 72, o: 0.82 }, { top: '24%', w: 160, d: 78, o: 0.15 },
]
function Clouds() {
  return (
    <>
      {CLOUDS.map((c, i) => (
        <div key={i} className="loop absolute left-0" style={{ top: c.top, width: c.w, animation: `drift ${c.d}s linear ${-c.d * c.o}s infinite` }}>
          <svg viewBox="0 0 200 80" className="w-full" overflow="visible">
            <defs>
              <linearGradient id={`cl${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0.35" style={{ stopColor: v('cloud') }} /><stop offset="1" style={{ stopColor: v('cloudShade') }} />
              </linearGradient>
            </defs>
            <ellipse cx="100" cy="74" rx="78" ry="5" style={{ fill: v('cloudShade') }} opacity="0.35" />
            <path d="M22 70 C2 70 4 44 26 46 C24 24 54 18 64 34 C70 10 112 6 120 32 C132 16 164 22 160 44 C186 42 194 70 172 70 Z" fill={`url(#cl${i})`} />
            <path d="M40 44 C44 32 58 30 64 38 M96 26 C104 18 116 22 118 30" style={{ stroke: v('rim') }} strokeOpacity="0.45" strokeWidth="3" fill="none" strokeLinecap="round" />
          </svg>
        </div>
      ))}
    </>
  )
}

function Birds() {
  return (
    <div className="loop absolute left-0 top-[24%] w-24" style={{ animation: 'fly 46s linear -12s infinite', opacity: v('birds') }}>
      <svg viewBox="0 0 100 40" className="w-full" overflow="visible" fill="none" stroke="#3b3a4a" strokeWidth="2.2" strokeLinecap="round">
        {[[16, 20, 0], [46, 8, 0.3], [70, 26, 0.6]].map(([x, y, dl], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            {/* each wing rotates about the body, so the bird never flattens */}
            <path d="M0 0 Q-5 -5 -11 -2" className="loop svg-box" style={{ animation: `wingL 0.8s ease-in-out ${-dl}s infinite`, transformOrigin: '100% 100%' }} />
            <path d="M0 0 Q5 -5 11 -2" className="loop svg-box" style={{ animation: `wingR 0.8s ease-in-out ${-dl}s infinite`, transformOrigin: '0% 100%' }} />
            <circle r="1.4" fill="#3b3a4a" stroke="none" />
          </g>
        ))}
      </svg>
    </div>
  )
}

/* ---------------- land ---------------- */
// Hill = gradient body + shade washes on the side away from the light + a rim highlight on the lit crest.
function Hill({ d, top, bot, id, rim = true }: { d: string; top: string; bot: string; id: string; rim?: boolean }) {
  return (
    <g>
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: v(top) }} /><stop offset="1" style={{ stopColor: v(bot) }} />
        </linearGradient>
      </defs>
      <path d={d} fill={`url(#${id}b)`} />
      <path d={d} fill="url(#washL)" style={{ opacity: v('shadeL') }} />
      <path d={d} fill="url(#washR)" style={{ opacity: v('shadeR') }} />
      {rim && <path d={d} fill="none" style={{ stroke: v('rim') }} strokeWidth="2.5" strokeOpacity="0.28" />}
    </g>
  )
}

const Washes = () => (
  <defs>
    <radialGradient id="treeHl">
      <stop offset="0" style={{ stopColor: v('rim') }} stopOpacity="0.4" /><stop offset="1" style={{ stopColor: v('rim') }} stopOpacity="0" />
    </radialGradient>
    <linearGradient id="washL" x1="0" x2="1">
      <stop offset="0" style={{ stopColor: v('shade') }} stopOpacity="0.9" /><stop offset="0.7" style={{ stopColor: v('shade') }} stopOpacity="0" />
    </linearGradient>
    <linearGradient id="washR" x1="1" x2="0">
      <stop offset="0" style={{ stopColor: v('shade') }} stopOpacity="0.9" /><stop offset="0.7" style={{ stopColor: v('shade') }} stopOpacity="0" />
    </linearGradient>
  </defs>
)

function Tree({ x, y, s = 1, sway = 0 }: { x: number; y: number; s?: number; sway?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="4" cy="1" rx="26" ry="4.5" style={{ fill: v('shade') }} opacity="0.3" />
      <rect x="-3" y="-30" width="6" height="31" rx="2" style={{ fill: v('trunk') }} />
      <g className="loop svg-box" style={{ animation: `sway ${6 + sway}s ease-in-out ${-sway}s infinite`, transformOrigin: '50% 100%' }}>
        <circle cx="0" cy="-48" r="26" fill="url(#treeBody)" />
        <circle cx="-15" cy="-34" r="15" fill="url(#treeBody)" />
        <circle cx="15" cy="-36" r="16" fill="url(#treeBody)" />
        <circle cx="-10" cy="-56" r="16" fill="url(#treeHl)" style={{ opacity: v('hlL') }} />
        <circle cx="10" cy="-56" r="16" fill="url(#treeHl)" style={{ opacity: v('hlR') }} />
      </g>
    </g>
  )
}

function Cottage() {
  return (
    <g>
      <defs>
        <radialGradient id="winGlow"><stop offset="0" style={{ stopColor: v('window') }} stopOpacity="0.8" /><stop offset="1" style={{ stopColor: v('window') }} stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="940" cy="366" rx="58" ry="6" style={{ fill: v('shade') }} opacity="0.4" />
      <ellipse cx="938" cy="368" rx="64" ry="10" style={{ fill: v('mid1') }} />
      {/* side wall (in perspective), front wall + gable */}
      <path d="M942 322 L982 315 L982 358 L942 365 Z" style={{ fill: v('wallSide') }} />
      <path d="M898 324 L920 297 L942 324 L942 365 L898 365 Z" style={{ fill: v('wall') }} />
      <path d="M898 362 L942 362 L942 365 L898 365 Z" style={{ fill: v('shade') }} opacity="0.25" />
      {/* roof plane + front trim */}
      <path d="M920 296 L960 289 L986 317 L945 325 Z" style={{ fill: v('roofR') }} />
      <path d="M920 296 L960 289 L963 293 L924 300 Z" fill="#fff" opacity="0.18" />
      <path d="M894 327 L920 294 L947 327" fill="none" style={{ stroke: v('roofL') }} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      {/* chimney + smoke */}
      <path d="M963 279 L973 278 L973 300 L963 302 Z" style={{ fill: v('wallSide') }} />
      <path d="M961 277 L975 276 L975 280 L961 281 Z" style={{ fill: v('roofL') }} />
      {[0, 1, 2].map((i) => (
        <circle key={i} cx="968" cy="272" r="5" style={{ fill: v('smoke'), animation: `smoke 4.5s ease-out ${-i * 1.5}s infinite` }} className="loop svg-box" />
      ))}
      {/* windows + door with evening glow */}
      <g style={{ opacity: v('windows') }}>
        <circle cx="920" cy="312" r="16" fill="url(#winGlow)" />
        <circle cx="962" cy="336" r="22" fill="url(#winGlow)" />
      </g>
      <circle cx="920" cy="312" r="4.2" style={{ fill: v('window') }} stroke="#fff" strokeOpacity="0.4" />
      <path d="M950 331 L959 329.5 L959 342 L950 343.5 Z M965 328.5 L974 327 L974 339.5 L965 341 Z" style={{ fill: v('window') }} />
      <path d="M914 365 L914 349 Q920 341 926 349 L926 365 Z" style={{ fill: v('door') }} />
      <circle cx="923.5" cy="356" r="0.9" fill="#f2d08e" />
    </g>
  )
}

function Lake() {
  return (
    <g>
      <defs>
        <linearGradient id="lakeBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: v('lake2') }} /><stop offset="1" style={{ stopColor: v('lake1') }} />
        </linearGradient>
      </defs>
      <path d="M520 392 C640 376 820 374 930 388 C950 410 900 444 760 450 C640 454 560 446 535 430 C505 418 505 400 520 392 Z" fill="url(#lakeBody)" />
      <path d="M530 394 C650 380 820 378 925 390" fill="none" style={{ stroke: v('glint') }} strokeOpacity="0.5" strokeWidth="2" />
      {[[610, 408, 40, 0], [720, 420, 28, 1.2], [820, 404, 34, 2.1], [660, 432, 22, 0.6], [880, 422, 18, 1.7]].map(([x, y, w, dl], i) => (
        <rect key={i} x={x} y={y} width={w} height="2.2" rx="1.1" style={{ fill: v('glint'), animation: `shimmer 4s ease-in-out ${-dl}s infinite` }} className="loop" />
      ))}
    </g>
  )
}

function Boat() {
  return (
    <g transform="translate(640 412)">
      <g className="loop" style={{ animation: 'sail 40s ease-in-out infinite alternate' }}>
        <g className="loop svg-box" style={{ animation: 'bob 4.6s ease-in-out infinite', transformOrigin: '50% 100%' }}>
          <path d="M1 -3 L1 -40 L22 -5 Z" style={{ fill: v('sail') }} />
          <path d="M1 -40 L22 -5 L14 -5 Z" style={{ fill: v('sailShade') }} opacity="0.7" />
          <path d="M-2 -5 L-2 -33 L-18 -6 Z" style={{ fill: v('sailShade') }} />
          <rect x="-0.6" y="-42" width="2.4" height="40" style={{ fill: v('hull') }} />
          <path d="M-25 -2 L26 -2 L17 8 L-17 8 Z" style={{ fill: v('hull') }} />
          <path d="M-25 -2 L26 -2 L24 0.5 L-23 0.5 Z" fill="#fff" opacity="0.25" />
        </g>
        {/* reflection */}
        <g transform="translate(0 18) scale(1 -0.5)" opacity="0.22">
          <path d="M1 -3 L1 -40 L22 -5 Z M-2 -5 L-2 -33 L-18 -6 Z" style={{ fill: v('sail') }} />
        </g>
        <ellipse cx="0" cy="9" rx="30" ry="2" style={{ fill: v('shade') }} opacity="0.25" />
      </g>
    </g>
  )
}

function Balloon({ at, scale }: { at: { x: number; y: number }; scale: number }) {
  const x = useSpring(at.x, { stiffness: 30, damping: 16 })
  const y = useSpring(at.y, { stiffness: 30, damping: 16 })
  useEffect(() => { x.set(at.x); y.set(at.y) }, [at.x, at.y, x, y])
  const w = BALLOON.w * scale, h = BALLOON.h * scale
  return (
    <motion.div data-balloon className="absolute left-0 top-0" style={{ x, y, width: w, height: h, marginLeft: -w / 2, marginTop: -h / 2 }}>
      <svg viewBox="-32 -38 64 86" className="loop size-full" overflow="visible" style={{ animation: 'float 9s ease-in-out infinite' }}>
        <defs>
          <radialGradient id="balloonBody" cx="0.4" cy="0.35" r="0.75">
            <stop offset="0" style={{ stopColor: v('balloonB') }} /><stop offset="0.5" style={{ stopColor: v('balloonA') }} />
            <stop offset="1" style={{ stopColor: v('shade') }} stopOpacity="0.9" />
          </radialGradient>
        </defs>
        <path d="M0 -34 C22 -34 30 -14 24 2 C19 14 9 22 5 28 L-5 28 C-9 22 -19 14 -24 2 C-30 -14 -22 -34 0 -34 Z" fill="url(#balloonBody)" />
        <path d="M0 -34 C9 -30 10 10 5 28 L-5 28 C-10 10 -9 -30 0 -34 Z" style={{ fill: v('balloonB') }} opacity="0.75" />
        <ellipse cx="-11" cy="-18" rx="5" ry="9" fill="#fff" style={{ opacity: `calc(${v('hlL')} * 0.35 + 0.08)` }} />
        <ellipse cx="11" cy="-18" rx="5" ry="9" fill="#fff" style={{ opacity: `calc(${v('hlR')} * 0.35)` }} />
        <path d="M-5 28 L-4 37 M5 28 L4 37" style={{ stroke: v('trunk') }} strokeWidth="1" />
        <rect x="-5" y="36" width="10" height="8" rx="1.5" style={{ fill: v('trunk') }} />
      </svg>
    </motion.div>
  )
}

/* ---------------- public component ---------------- */
export interface ScenePlant { id: string; name: string; color: string; p: number; label: string; action: string }

export function Meadow(props: {
  time: TimeOfDay
  timeSetting: 'auto' | TimeOfDay
  onTimeSetting: (t: 'auto' | TimeOfDay) => void
  greeting: string
  date: string
  done: number
  total: number
  streak: number
  xp: number
  plants: ScenePlant[]
  onPlant: (id: string) => void
  onAdd: () => void
}) {
  const { time, plants } = props
  const root = useRef<HTMLElement>(null)
  const active = useActive(root)
  const reduce = useReducedMotionConfig()
  const px = useMotionValue(0)
  const py = useMotionValue(0)
  const pointer = { x: useSpring(px, { stiffness: 60, damping: 18 }), y: useSpring(py, { stiffness: 60, damping: 18 }) }
  const [size, setSize] = useState({ w: 1200, h: 400 })
  const [keep, setKeep] = useState<Rect[]>([])

  useLayoutEffect(() => {
    if (!root.current) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width + 32, h: e.contentRect.height + 32 })) // layers bleed 16px
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [])

  // Header boxes (in layer coords: layers bleed 16px) that the sun, moon and balloon must stay clear of.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => {
      const o = el.getBoundingClientRect()
      const next = [...el.querySelectorAll('[data-keep]')].map((n) => {
        const r = n.getBoundingClientRect()
        return { l: r.left - o.left + 16, t: r.top - o.top + 16, r: r.right - o.left + 16, b: r.bottom - o.top + 16 }
      })
      setKeep((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    measure()
    document.fonts?.ready.then(measure)
  }, [size, props.greeting, props.date, props.done, props.total, props.streak, props.xp])

  // The banner clips (overflow: clip) so focus/scrollIntoView can never scroll it sideways; guard that in dev.
  useEffect(() => {
    const el = root.current
    if (!import.meta.env.DEV || !el) return
    const check = () => { if (el.scrollLeft || el.scrollTop) console.error('Meadow banner scrolled', el.scrollLeft, el.scrollTop) }
    el.addEventListener('scroll', check)
    return () => el.removeEventListener('scroll', check)
  }, [])

  const target = skyTarget(time, size, keep)
  const vbScale = Math.max(size.w / VB.w, size.h / VB.h)
  const balloon = placeBalloon(size.w, size.h, keep, target.body, { w: BALLOON.w * vbScale * 0.8, h: BALLOON.h * vbScale * 0.8 })

  const onMove = (e: React.PointerEvent) => {
    if (reduce || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    px.set(((e.clientX - r.left) / r.width) * 2 - 1)
    py.set(((e.clientY - r.top) / r.height) * 2 - 1)
  }
  const onLeave = () => { px.set(0); py.set(0) }

  const style = { ...paletteVars(time), transition: paletteTransition } as CSSProperties
  const ink = { color: v('ink'), textShadow: `0 0 18px color-mix(in srgb, ${v('halo')} 65%, transparent)`, transition: 'color 1.4s ease' }

  return (
    <Pointer.Provider value={pointer}>
      <section ref={root} aria-label="Your meadow" data-paused={!active} onPointerMove={onMove} onPointerLeave={onLeave}
        className="relative isolate h-[440px] overflow-clip rounded-[28px] shadow-lift md:h-[460px]" style={style}>
        {/* sky: four gradients cross-fading (opacity only) */}
        {(Object.keys(SKY) as TimeOfDay[]).map((t) => (
          <div key={t} aria-hidden className="absolute inset-0 transition-opacity duration-[1400ms]" style={{ background: skyCss(SKY[t]), opacity: t === time ? 1 : 0 }} />
        ))}
        <Layer depth={1}><Stars /></Layer>
        <Layer depth={2}><SunMoon time={time} size={size} target={target} /></Layer>
        <Layer depth={4}><Clouds /></Layer>
        <Layer depth={5}>
          <Art>
            <Washes />
            <Hill id="far" top="far1" bot="far2" d="M0 318 C120 290 260 282 380 300 S600 330 720 304 S960 262 1100 290 S1340 322 1460 296 S1580 282 1600 290 L1600 560 L0 560 Z" />
            <g opacity="0.55">
              {[[300, 300, 0.4], [330, 304, 0.32], [1180, 288, 0.38], [1215, 292, 0.3], [1500, 296, 0.34]].map(([x, y, s], i) => <Tree key={i} x={x} y={y} s={s} sway={i} />)}
            </g>
          </Art>
        </Layer>
        <Layer depth={7}><Birds /></Layer>
        {/* no clear spot (very long header on a small screen): leave the balloon out rather than cover text */}
        {balloon.cost < Infinity && <Layer depth={6}><Balloon at={balloon} scale={vbScale * 0.8} /></Layer>}
        <Layer depth={9}>
          <Art>
            <defs>
              <linearGradient id="treeBody" x1="0.2" y1="0" x2="0.8" y2="1">
                <stop offset="0" style={{ stopColor: v('tree1') }} /><stop offset="1" style={{ stopColor: v('tree2') }} />
              </linearGradient>
            </defs>
            <Washes />
            <Lake />
            <Hill id="shore" top="mid2" bot="mid2" rim={false} d="M540 440 C660 456 820 456 940 436 L940 560 L540 560 Z" />
            <Boat />
            <Hill id="ml" top="mid1" bot="mid2" d="M0 346 C180 318 380 322 520 360 C590 380 640 410 655 445 C665 470 668 500 668 560 L0 560 Z" />
            <Hill id="mr" top="mid1" bot="mid2" d="M1600 325 C1440 296 1200 300 1030 338 C960 352 905 372 875 405 C855 428 848 455 850 490 L850 560 L1600 560 Z" />
            <Cottage />
            <Tree x={1012} y={352} s={0.75} sway={1.3} />
            <Tree x={250} y={338} s={0.9} sway={0.4} />
            <Tree x={320} y={342} s={0.7} sway={2.1} />
            <Tree x={1250} y={318} s={0.85} sway={0.9} />
            <Tree x={1340} y={316} s={0.6} sway={1.8} />
          </Art>
        </Layer>
        <Layer depth={12}>
          <Art>
            <Washes />
            <Hill id="near" top="near1" bot="near2" d="M0 466 C200 444 420 450 620 462 C760 470 880 468 1040 458 C1240 446 1440 450 1600 466 L1600 560 L0 560 Z" />
            {/* grass tufts */}
            {[120, 380, 560, 980, 1180, 1420].map((x, i) => (
              <path key={x} d={`M${x} ${478 + (i % 2) * 10} q3 -14 6 0 q4 -18 7 0 q3 -12 6 0`} fill="none" style={{ stroke: v('leaf') }} strokeWidth="2.5" strokeLinecap="round" />
            ))}
          </Art>
        </Layer>

        {/* plants: real buttons, so the scene is keyboard and screen-reader usable */}
        <Plants plants={plants} size={size} onPlant={props.onPlant} onAdd={props.onAdd} />

        {/* header */}
        <header className="absolute inset-x-0 top-0 flex flex-col gap-3 p-5 md:flex-row md:items-start md:justify-between md:p-8">
          <div style={ink}>
            <h1 className="font-serif text-[2.4rem] leading-none md:text-6xl"><span data-keep>{props.greeting}</span></h1>
            <p className="mt-2 text-[15px] font-medium md:text-base" style={{ color: v('inkSoft'), transition: 'color 1.4s ease' }}>
              <span data-keep>{props.date} · {props.total ? `${props.done} of ${props.total} done` : 'nothing planted yet'}</span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2" style={{ textShadow: 'none' }}>
              <Chip><Flame size={15} aria-hidden className="text-accent" /> {props.streak}-day streak</Chip>
              <Chip><Sparkles size={15} aria-hidden className="text-accent" /> {props.xp} XP today</Chip>
            </div>
          </div>
          <div data-keep role="group" aria-label="Time of day" className="flex w-fit rounded-full bg-card/80 p-0.5 text-ink shadow-soft backdrop-blur-md md:gap-0.5 md:p-1">
            <TimeBtn on={props.timeSetting === 'auto'} label="Follow the clock" onClick={() => props.onTimeSetting('auto')}>
              <span className="px-1.5 text-[13px] font-semibold">Auto</span>
            </TimeBtn>
            {TIMES.map(({ t, label, Icon }) => (
              <TimeBtn key={t} on={props.timeSetting === t} label={label} onClick={() => props.onTimeSetting(t)}><Icon size={17} aria-hidden /></TimeBtn>
            ))}
          </div>
        </header>
      </section>
    </Pointer.Provider>
  )
}

const Chip = ({ children }: { children: ReactNode }) => (
  <span data-keep className="flex items-center gap-1.5 rounded-full bg-card/80 px-3 py-1 text-[13px] font-semibold text-ink shadow-soft backdrop-blur-md">{children}</span>
)

const TimeBtn = ({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} aria-label={label} title={label} onClick={onClick}
    className="group grid h-11 min-w-11 place-items-center rounded-full md:h-8 md:min-w-8">
    {/* 44px touch target on phones; the visible pill stays 32px */}
    <span className={`grid h-8 min-w-8 place-items-center rounded-full px-1.5 transition-colors ${on ? 'bg-ink text-paper' : 'group-hover:bg-paper-2'}`}>{children}</span>
  </button>
)

function Plants({ plants, size, onPlant, onAdd }: { plants: ScenePlant[]; size: { w: number; h: number }; onPlant: (id: string) => void; onAdd: () => void }) {
  if (plants.length === 0) {
    return (
      <div className="absolute inset-x-0 bottom-10 flex justify-center">
        <button type="button" onClick={onAdd} className="flex items-center gap-2 rounded-full bg-card/90 px-4 py-2 font-semibold text-ink shadow-soft backdrop-blur">
          <Sprout size={18} aria-hidden className="text-accent" /> Plant your first habit
        </button>
      </div>
    )
  }
  const spots = layoutPlants(plants.map((p) => p.id), size.w, size.h)
  const row = (back: boolean) => plants.map((p, i) => spots[i].back === back && (
    <PlantButton key={p.id} plant={p} spot={spots[i]} w={size.w} onClick={() => onPlant(p.id)} />
  ))
  // back row first (behind, less parallax), front row on top: depth comes from size, height and parallax
  return (
    <>
      <Layer depth={11}>{row(true)}</Layer>
      <Layer depth={14}>{row(false)}</Layer>
    </>
  )
}

function PlantButton({ plant, spot, w, onClick }: { plant: ScenePlant; spot: ReturnType<typeof layoutPlants>[number]; w: number; onClick: () => void }) {
  const tip = `tip-${plant.id}`
  const hit = Math.max(44, spot.size)
  const side = spot.x < w * 0.2 ? 'left-0' : spot.x > w * 0.8 ? 'right-0' : 'left-1/2 -translate-x-1/2'
  return (
    <button type="button" onClick={onClick} aria-label={`${plant.name}: ${plant.label}. ${plant.action}`} aria-describedby={tip}
      className="group pointer-events-auto absolute rounded-2xl outline-offset-2"
      style={{ left: spot.x - hit / 2, bottom: spot.bottom, width: hit, height: (spot.size * 11) / 6 }}>
      <Plant p={plant.p} color={plant.color} seed={plant.id} tall={spot.tall}
        className="mx-auto h-full transition-transform duration-300 group-hover:-translate-y-1 group-active:scale-95" />
      <span id={tip} role="tooltip"
        className={`pointer-events-none absolute bottom-full mb-1 w-max max-w-[12rem] rounded-xl bg-card/95 px-3 py-1.5 text-center text-[13px] leading-tight text-ink opacity-0 shadow-soft transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 ${side}`}>
        <strong className="block font-semibold">{plant.name}</strong>
        <span className="text-ink-soft">{plant.label}</span>
      </span>
    </button>
  )
}
