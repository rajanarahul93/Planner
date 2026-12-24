import { useEffect, useMemo, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Plus, TrendingUp } from 'lucide-react'
import { Card } from '../cards/DayCards'
import { useMedia } from '../lib/hooks'
import type { PhotoRow, VisionItem } from '../lib/vision'
import { useStore } from '../store'

// ---------- built-in illustrations (original; light from the upper left) ----------
const ART: Record<string, ReactNode> = {
  mountain: <>
    <defs><linearGradient id="vaSky1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f7d9b8" /><stop offset="1" stopColor="#fbeedd" /></linearGradient></defs>
    <rect width="200" height="160" fill="url(#vaSky1)" />
    <circle cx="150" cy="44" r="18" fill="#fff4d6" /><circle cx="150" cy="44" r="28" fill="#fff4d6" opacity="0.35" />
    <path d="M0 120 L52 54 L82 88 L118 40 L200 120 Z" fill="#8a9cc4" /><path d="M118 40 L200 120 L150 120 Z" fill="#6c7fa8" />
    <path d="M52 54 L64 70 L56 68 L48 74 L42 66 Z M118 40 L132 58 L122 56 L112 62 L106 54 Z" fill="#fff" />
    <path d="M0 132 Q60 104 120 124 T200 118 V160 H0 Z" fill="#7fa65a" /><path d="M0 146 Q70 126 200 140 V160 H0 Z" fill="#5f8a44" />
  </>,
  sea: <>
    <defs><linearGradient id="vaSky2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bfe0f2" /><stop offset="1" stopColor="#fdf1df" /></linearGradient></defs>
    <rect width="200" height="160" fill="url(#vaSky2)" />
    <circle cx="56" cy="58" r="20" fill="#fff1c9" />
    <rect y="92" width="200" height="40" fill="#4f9cc4" /><path d="M0 100 q12 -4 24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0" stroke="#bfe3f3" strokeWidth="2" fill="none" />
    <path d="M120 92 l18 -34 l2 34 Z" fill="#fff" /><path d="M141 92 l14 -22 v22 Z" fill="#f2c6a0" /><path d="M112 94 h44 l-6 8 h-32 Z" fill="#a24936" />
    <path d="M0 128 Q90 116 200 130 V160 H0 Z" fill="#f2dcb0" /><path d="M0 142 Q100 132 200 146 V160 H0 Z" fill="#e8c993" />
  </>,
  cottage: <>
    <rect width="200" height="160" fill="#e9f1df" /><circle cx="160" cy="34" r="14" fill="#fff4d6" />
    <path d="M0 118 Q100 96 200 116 V160 H0 Z" fill="#9cc27a" />
    <rect x="62" y="70" width="76" height="52" fill="#fbeedd" /><rect x="62" y="70" width="10" height="52" fill="#e8d6ba" />
    <path d="M54 74 L100 40 L146 74 Z" fill="#b0532f" /><path d="M100 40 L146 74 H120 Z" fill="#8f3b22" />
    <rect x="92" y="94" width="16" height="28" rx="8" fill="#6e4a31" /><rect x="72" y="84" width="14" height="12" fill="#bfe0f2" /><rect x="114" y="84" width="14" height="12" fill="#ffd27a" />
    <rect x="120" y="44" width="8" height="16" fill="#8c7f70" /><circle cx="40" cy="104" r="14" fill="#5f8a44" /><circle cx="168" cy="104" r="11" fill="#5f8a44" />
  </>,
  garden: <>
    <rect width="200" height="160" fill="#fdf0e4" />
    <path d="M0 110 Q100 90 200 110 V160 H0 Z" fill="#8fb26a" />
    {[[30, 'ea5a82'], [62, 'f7a21e'], [96, '9562e0'], [130, 'ea5a82'], [164, 'f2763c']].map(([x, c], i) => (
      <g key={i} transform={`translate(${x} ${84 + (i % 2) * 10})`}>
        <path d="M0 0 V44" stroke="#4c8a42" strokeWidth="3" /><path d="M0 26 q-12 -4 -14 -14 q12 2 14 14" fill="#5f8a44" />
        {[0, 72, 144, 216, 288].map((r) => <ellipse key={r} cx="0" cy="-9" rx="6" ry="10" fill={`#${c}`} transform={`rotate(${r})`} />)}
        <circle r="5" fill="#ffe7a3" /><circle cx="-1.5" cy="-1.5" r="2" fill="#fff" opacity="0.7" />
      </g>
    ))}
  </>,
  balloon: <>
    <defs><linearGradient id="vaSky5" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4c9b8" /><stop offset="1" stopColor="#fbe9d9" /></linearGradient>
      <radialGradient id="vaBal" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#ffd7a6" /><stop offset="1" stopColor="#d6434c" /></radialGradient></defs>
    <rect width="200" height="160" fill="url(#vaSky5)" />
    <ellipse cx="44" cy="40" rx="22" ry="8" fill="#fff" opacity="0.8" /><ellipse cx="160" cy="70" rx="26" ry="8" fill="#fff" opacity="0.7" />
    <path d="M100 20 C130 20 140 50 126 74 L110 96 H90 L74 74 C60 50 70 20 100 20 Z" fill="url(#vaBal)" />
    <path d="M100 20 C108 30 110 70 104 96 M100 20 C92 30 90 70 96 96" stroke="#fff" strokeWidth="2" opacity="0.5" fill="none" />
    <path d="M92 96 L94 110 M108 96 L106 110" stroke="#6e4a31" /><rect x="92" y="110" width="16" height="12" rx="2" fill="#a26c40" />
    <path d="M0 140 Q50 124 100 138 T200 134 V160 H0 Z" fill="#8a9cc4" />
  </>,
  stars: <>
    <defs><linearGradient id="vaNight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1c2547" /><stop offset="1" stopColor="#4b4a7a" /></linearGradient></defs>
    <rect width="200" height="160" fill="url(#vaNight)" />
    {[[20, 24], [44, 60], [76, 18], [120, 40], [150, 16], [178, 54], [96, 70], [60, 96], [168, 92], [30, 82]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 ? 1.3 : 2.2} fill="#fff6dc" />)}
    <path d="M152 30 a14 14 0 1 0 12 22 a11 11 0 1 1 -12 -22 Z" fill="#fff1c9" />
    <path d="M0 132 Q60 112 120 128 T200 122 V160 H0 Z" fill="#2c3358" />
    <path d="M86 132 l14 -16 l14 16 Z" fill="#e8b33c" opacity="0.9" />
  </>,
}

export function Art({ id, className = '' }: { id: string; className?: string }) {
  return <svg viewBox="0 0 200 160" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden>{ART[id] ?? ART.mountain}</svg>
}

/** Object URL for a stored photo, released when no longer shown. */
export const usePhotoUrl = (photo?: PhotoRow) => {
  const url = useMemo(() => (photo ? URL.createObjectURL(photo.blob) : undefined), [photo])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A polaroid with tape and a slight turn; tilts in 3D towards the pointer. */
export function Polaroid({ item, width = 220, children, tilt = true, style, className = '' }: {
  item: VisionItem; width?: number | string; children?: ReactNode; tilt?: boolean; style?: CSSProperties; className?: string
}) {
  const photo = useStore((s) => (item.photoId ? s.photos[item.photoId] : undefined))
  const url = usePhotoUrl(photo)
  const inner = useRef<HTMLDivElement>(null)
  const move = (e: PointerEvent) => {
    if (!tilt || e.pointerType !== 'mouse' || e.buttons || reduced() || !inner.current) return
    const r = inner.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    inner.current.style.transform = `rotate(${item.tilt}deg) rotateX(${-y * 14}deg) rotateY(${x * 16}deg) translateZ(14px)`
  }
  const leave = () => { if (inner.current) inner.current.style.transform = `rotate(${item.tilt}deg)` }
  const tape = ((item.order * 37) % 5) - 2
  return (
    <div className={className} style={{ width, perspective: 700, ...style }} onPointerMove={move} onPointerLeave={leave}>
      <div ref={inner} className="relative bg-[#fffdf8] p-[6%] pb-0 transition-transform duration-300 ease-out motion-reduce:transition-none"
        style={{ transform: `rotate(${item.tilt}deg)`, boxShadow: '0 1px 1px rgb(46 36 25 / 0.12), 0 14px 26px -10px rgb(46 36 25 / 0.45), inset 1px 1px 0 #fff' }}>
        {/* tape: translucent, with rough ends */}
        <span aria-hidden className="absolute -top-3 left-1/2 h-7 w-[42%] -translate-x-1/2 bg-[#f3e2b8]/75 shadow-sm"
          style={{ rotate: `${tape * 2}deg`, clipPath: 'polygon(3% 0, 97% 4%, 100% 30%, 96% 60%, 100% 100%, 4% 96%, 0 70%, 3% 40%, 0 10%)' }} />
        <div className="aspect-[5/4] overflow-hidden bg-paper-2 shadow-[inset_0_0_0_1px_rgb(46_36_25/0.08)]">
          {url ? <img src={url} alt="" className="size-full object-cover" draggable={false} /> : <Art id={item.art} className="size-full" />}
        </div>
        <div className="px-1 pt-2 pb-3">
          <p className="truncate font-serif text-[1.35em] leading-tight text-[#2e2419]">{item.title}</p>
          {item.step && <p className="line-clamp-2 text-[0.8em] leading-snug text-[#66574a]">Next: {item.step}</p>}
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#efe5d3]"><div className="h-full origin-left rounded-full bg-[#7fa65a] transition-transform duration-500 motion-reduce:transition-none" style={{ transform: `scaleX(${item.progress / 100})` }} /></div>
            <span className="num text-[0.75em] text-[#66574a]">{item.progress}%</span>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

export const sortedVision = (v: Record<string, VisionItem>) => Object.values(v).sort((a, b) => a.order - b.order)

/** Today: the dream that's furthest along (but not done), and one step forward. */
export function VisionCard() {
  const vision = useStore((s) => s.vision)
  const bump = useStore((s) => s.bumpVision)
  const phone = useMedia('(max-width: 639px)')
  const list = sortedVision(vision)
  const open = list.filter((v) => v.progress < 100)
  const hero = [...open].sort((a, b) => b.progress - a.progress)[0] ?? list[0]
  const behind = list.filter((v) => v.id !== hero?.id).slice(0, 2)
  return (
    <Card id="vision-h" tint="vision" title="Vision board" sub={list.length ? `${list.length} ${list.length === 1 ? 'dream' : 'dreams'} · ${list.length - open.length} done` : 'Pictures of what you\u2019re working towards'}
      action={<Link to="/app/vision" className="flex min-h-11 items-center gap-0.5 rounded-full px-3 text-sm font-semibold text-ink-soft hover:bg-white/50">Open <ChevronRight size={16} aria-hidden /></Link>}>
      {hero ? (
        <div className="mt-4 flex flex-1 items-center gap-4 sm:flex-col sm:items-stretch">
          <div className="relative shrink-0 self-center py-2" style={{ width: phone ? 128 : 190, height: phone ? 150 : 220 }}>
            {!phone && behind.map((v, i) => <Polaroid key={v.id} item={{ ...v, tilt: i ? 8 : -9 }} width={150} tilt={false} className="absolute top-4 opacity-90" style={{ [i ? 'right' : 'left']: -14, fontSize: 9 }} />)}
            <Polaroid item={hero} width={phone ? 128 : 170} className="absolute top-0 left-1/2 -translate-x-1/2" style={{ fontSize: phone ? 9 : 11 }} />
          </div>
          <div className="min-w-0 flex-1 sm:mt-1">
            <p className="text-[13px] font-semibold text-ink-soft">Next step</p>
            <p className="line-clamp-2 font-medium">{hero.step || 'Decide the first small step.'}</p>
            {hero.progress < 100
              ? <button onClick={() => bump(hero.id, 10)} className="mt-3 flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft"><TrendingUp size={17} aria-hidden /> <span className="max-sm:sr-only">Step forward</span><span className="sm:hidden" aria-hidden>Step</span> <span className="num font-medium opacity-85">+10%</span></button>
              : <p className="mt-2 text-sm font-semibold text-[#4c7a35]">All done. Time for a new dream?</p>}
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed border-[#e2bfb2] p-5 text-center">
          <p className="text-sm text-ink-soft">Pin a photo or a drawing of something you'd love to do.</p>
          <Link to="/app/vision?add=1" className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft"><Plus size={17} aria-hidden /> Pin your first dream</Link>
        </div>
      )}
    </Card>
  )
}
