import { useEffect, useId, useRef, useState } from 'react'
import { motion, useReducedMotionConfig } from 'motion/react'
import { HABIT_COLORS } from '../lib/habits'
import { mix } from './palette'

const SOFT = { type: 'spring', stiffness: 110, damping: 13 } as const // plants move softer than UI

/** Fires a new key each time p reaches 1 after mount (not on first render), for a reward burst. */
export const useBloomKey = (p: number) => {
  const [key, setKey] = useState(0)
  const prev = useRef(p)
  useEffect(() => {
    if (p >= 1 && prev.current < 1) setKey((k) => k + 1)
    prev.current = p
  }, [p])
  return key
}

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

/** 8 particles flying out from (0,0) in the parent SVG's coordinates. */
export function Burst({ k, color }: { k: number; color: string }) {
  const reduce = useReducedMotionConfig()
  if (!k || reduce) return null
  return (
    <g key={k} aria-hidden>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + 0.3
        const r = 20 + (i % 3) * 6
        return (
          <motion.circle key={i} r={i % 2 ? 2 : 2.8} fill={i % 3 ? color : '#fff3c4'}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r - 6, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.8, ease: [0.2, 0.8, 0.3, 1] }} />
        )
      })}
    </g>
  )
}

/** A habit as a plant: bud (p=0), half grown (0<p<1), full bloom (p=1). Viewbox 60×110, base at (30,100). */
export function Plant({ p, color, seed, className, tall = 1 }: { p: number; color: string; seed: string; className?: string; tall?: number }) {
  const uid = useId().replace(/:/g, '')
  const c = HABIT_COLORS[color] ?? HABIT_COLORS.sky
  const bloomKey = useBloomKey(p)
  const grow = 0.22 + 0.78 * p
  const stemLen = (16 + 62 * grow) * tall
  const open = p <= 0 ? 0 : p < 1 ? 0.3 + 0.35 * p : 1
  const h = hash(seed)
  const sway = { animationDuration: `${4 + (h % 30) / 10}s`, animationDelay: `-${(h % 50) / 10}s`, transformOrigin: '50% 100%' }

  return (
    <svg viewBox="0 0 60 110" className={className} aria-hidden overflow="visible">
      <defs>
        <radialGradient id={`pt${uid}`} cx="0.38" cy="0.3" r="0.8">
          <stop offset="0" stopColor={mix(c.petal, '#ffffff', 0.45)} />
          <stop offset="0.55" stopColor={c.petal} />
          <stop offset="1" stopColor={mix(c.petal, '#2a1a20', 0.28)} />
        </radialGradient>
        <radialGradient id={`cd${uid}`} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset="0.6" stopColor="#f0b84f" />
          <stop offset="1" stopColor="#b87a2a" />
        </radialGradient>
        {/* soft light behind an open bloom: warm white core, petal-tinted rim, so it lifts off any hill */}
        <radialGradient id={`hl${uid}`}>
          <stop offset="0" stopColor="#fff8e2" stopOpacity="0.95" />
          <stop offset="0.5" stopColor={mix(c.petal, '#fff8e2', 0.5)} stopOpacity="0.45" />
          <stop offset="1" stopColor={c.petal} stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* contact shadow + soil */}
      <ellipse cx="30" cy="101" rx="13" ry="2.6" fill="#000" opacity="0.2" />
      <path d="M19 101 Q30 94 41 101 Z" style={{ fill: 'var(--m-near2)' }} />
      <g className="loop svg-box" style={{ animationName: 'sway', ...sway }}>
        <motion.rect x="28.6" y="22" width="2.8" height="78" rx="1.4" style={{ fill: 'var(--m-stem)', transformBox: 'fill-box', originY: 1 }}
          initial={false} animate={{ scaleY: stemLen / 78 }} transition={SOFT} />
        {[{ f: 0.3, side: 1, show: true }, { f: 0.58, side: -1, show: p > 0.2 }].map((l, i) => (
          <motion.g key={i} initial={false} transition={SOFT} style={{ originX: 0, originY: 0.77 }}
            animate={{ x: 30, y: 100 - stemLen * l.f, scaleX: l.show ? l.side * (0.75 + 0.35 * grow) : 0, scaleY: l.show ? 0.75 + 0.35 * grow : 0 }}>
            <path d="M0 0 C5 -9 15 -10 21 -4 C15 2 6 3 0 0Z" style={{ fill: 'var(--m-leaf)' }} />
            <path d="M1 -0.5 C7 -3 13 -4 18 -4" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="0.8" fill="none" />
          </motion.g>
        ))}
        <motion.g initial={false} animate={{ x: 30, y: 100 - stemLen }} transition={SOFT}>
          <motion.circle r="25" fill={`url(#hl${uid})`} className="loop" initial={false}
            animate={{ opacity: open > 0.3 ? open : 0 }} style={{ animation: p >= 1 ? 'glow 3.2s ease-in-out infinite' : undefined }} />
          <motion.g initial={false} animate={{ scale: 0.25 + 0.75 * open, rotate: open * 20 }} transition={SOFT}>
            {Array.from({ length: 6 }, (_, i) => (
              <ellipse key={i} cx="0" cy="-8.5" rx="6.2" ry="9.5" fill={`url(#pt${uid})`} stroke={mix(c.petal, '#2a1a20', 0.45)} strokeWidth="0.7" transform={`rotate(${i * 60})`} />
            ))}
            <circle r="5.2" fill={`url(#cd${uid})`} />
            <circle r="1.6" cx="-1.6" cy="-1.8" fill="#fffbe6" opacity="0.8" />
          </motion.g>
          {/* closed bud cover, fades as petals open */}
          <motion.g initial={false} animate={{ opacity: open < 0.6 ? 1 - open * 1.5 : 0, scale: 1 - open * 0.3 }} transition={SOFT}>
            <path d="M0 -13 C7 -7 7 3 0 5 C-7 3 -7 -7 0 -13Z" fill={`url(#pt${uid})`} stroke={mix(c.petal, '#2a1a20', 0.45)} strokeWidth="0.7" />
            <path d="M-6 1 C-4 6 4 6 6 1 C3 3 -3 3 -6 1Z" style={{ fill: 'var(--m-leaf)' }} />
          </motion.g>
          <Burst k={bloomKey} color={c.petal} />
        </motion.g>
      </g>
    </svg>
  )
}
