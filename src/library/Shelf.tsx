import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { bookLook, type Book } from '../lib/library'
import { useStore } from '../store'
import { count } from '../lib/text'

const COVER_PATTERN: Record<string, (ink: string) => string> = {
  stripes: (c) => `repeating-linear-gradient(135deg, ${c}55 0 7px, transparent 7px 19px)`,
  dots: (c) => `radial-gradient(${c}66 2.2px, transparent 2.7px) 0 0 / 13px 13px`,
  arches: (c) => `radial-gradient(circle at 50% 118%, ${c}77 0 26%, transparent 26.5% 36%, ${c}55 36.5% 44%, transparent 44.5% 54%, ${c}33 54.5% 62%, transparent 62.5%)`,
  waves: (c) => `repeating-radial-gradient(circle at 0 100%, transparent 0 10px, ${c}44 10px 13px)`,
  diamonds: (c) => `linear-gradient(45deg, ${c}33 25%, transparent 25% 75%, ${c}33 75%) 0 0 / 18px 18px, linear-gradient(-45deg, ${c}33 25%, transparent 25% 75%, ${c}33 75%) 0 0 / 18px 18px`,
  sun: (c) => `radial-gradient(circle at 50% 36%, ${c}88 0 14%, transparent 14.5%), repeating-conic-gradient(from 0deg at 50% 36%, ${c}33 0 6deg, transparent 6deg 18deg)`,
}

/** A generated front cover: colour, a simple pattern and the title. Never real cover art. */
export function Cover({ book, className = '', style, ribbon }: { book: Book; className?: string; style?: CSSProperties; ribbon?: boolean }) {
  const look = bookLook(book)
  return (
    <div className={`relative flex flex-col overflow-hidden ${className}`}
      style={{ background: `${COVER_PATTERN[look.pattern](look.ink)}, ${look.base}`, color: look.ink, ...style }}>
      {/* light from the upper left, a crease by the spine */}
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(140% 90% at 0% 0%, rgb(255 255 255 / 0.22), transparent 55%), linear-gradient(90deg, rgb(0 0 0 / 0.28) 0 3px, rgb(255 255 255 / 0.12) 3px 5px, transparent 7px)' }} />
      <div className={`relative mt-[16%] rounded-[3px] px-1.5 py-1.5 text-center ${ribbon ? 'mr-[30%] ml-[7%]' : 'mx-[9%]'}`} style={{ background: look.base, boxShadow: `0 0 0 1px ${look.ink}55` }}>
        <p className="line-clamp-3 font-serif leading-[1.05]" style={{ fontSize: 'clamp(10px, calc(var(--d, 110px) * 0.13), 18px)' }}>{book.title}</p>
      </div>
      {book.author && <p className="relative mt-auto mb-[9%] truncate px-2 text-center font-semibold tracking-wide uppercase opacity-90" style={{ fontSize: 'clamp(6px, calc(var(--d, 110px) * 0.065), 10px)' }}>{book.author}</p>}
    </div>
  )
}

/** Height of a full-size spine; the shelf scales it. */
const BASE_H = 150

/** A book standing on the shelf, spine out. Hover, focus or tap pulls it out and turns it to show its cover. */
export function ShelfBook({ book, scale = 1, open, onPress, current }: { book: Book; scale?: number; open?: boolean; onPress?: () => void; current?: boolean }) {
  const look = bookLook(book)
  const h = Math.round(BASE_H * scale * look.height)
  const t = Math.round(look.thick * scale)
  const d = Math.round(h * 0.7)
  const pct = Math.round((book.page / book.pages) * 100)
  const status = book.status === 'finished' ? 'finished' : book.status === 'reading' ? `reading, page ${book.page} of ${book.pages}${current ? ', current book' : ''}` : 'want to read'
  return (
    <motion.button layout="position" layoutId={`book-${book.id}`} type="button" onClick={onPress} data-open={open ?? false} aria-pressed={open ?? false}
      aria-label={`${book.title}${book.author ? ` by ${book.author}` : ''}, ${status}`}
      className="book" style={{ '--t': `${t}px`, '--h': `${h}px`, '--d': `${d}px` } as CSSProperties}>
      <span className="book-body" aria-hidden>
        <span className="book-face book-spine flex flex-col items-center overflow-hidden" style={{
          color: look.ink,
          background: `linear-gradient(90deg, rgb(255 255 255 / 0.22), transparent 28%, transparent 70%, rgb(0 0 0 / 0.25)), ${look.base}`,
        }}>
          <span className="mt-[10%] block h-[3px] w-full opacity-70" style={{ background: look.ink }} />
          {look.band > 0 && <span className="mt-[3px] block h-[2px] w-full opacity-50" style={{ background: look.ink }} />}
          {t >= 17 && (
            // shrink a long title to fit; past the smallest size it ends with "…"
            <span className="mt-2 block overflow-hidden font-serif leading-none text-ellipsis whitespace-nowrap [writing-mode:vertical-rl]"
              style={{ maxHeight: Math.round(h * 0.7), fontSize: Math.max(9, Math.min(14, t * 0.48, (h * 0.7) / (book.title.length * 0.47))) }}>{book.title}</span>
          )}
          {book.status === 'reading' && pct > 0 && <span className="absolute bottom-[8%] h-[3px] w-[60%] rounded-full bg-white/30"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: look.ink }} /></span>}
          <span className="absolute bottom-[5%] block h-[3px] w-full opacity-70" style={{ background: look.ink }} />
        </span>
        <Cover book={book} className="book-face book-cover" />
        <span className="book-face book-edge" />
        <span className="book-face book-top" />
      </span>
      {/* reduced motion: the cover fades in flat instead of turning */}
      <Cover book={book} className="book-flat absolute bottom-0 left-1/2 z-10 -translate-x-1/2 rounded-[3px] shadow-lift" style={{ width: d, height: h }} />
    </motion.button>
  )
}

/** The current book, face out on a little stand, with a ribbon that runs down the cover as pages are logged. */
export function FaceOutBook({ book, height, onPress }: { book: Book; height: number; onPress?: () => void }) {
  const w = Math.round(height * 0.7)
  const p = book.pages ? book.page / book.pages : 0
  return (
    <div className="relative shrink-0" style={{ width: w + 12, height: height + 10, perspective: 700 }} role={onPress ? undefined : 'img'}
      aria-label={onPress ? undefined : `Current book: ${book.title}, page ${book.page} of ${book.pages}`}>
      {onPress && <button type="button" onClick={onPress} aria-label={`Current book: ${book.title}, page ${book.page} of ${book.pages}. Log pages`} className="absolute inset-0 z-10 rounded-[4px]" />}
      <div className="absolute bottom-[6px] left-1" style={{ width: w, height, transform: 'rotateY(16deg) rotateX(2deg)', transformOrigin: 'left bottom', ['--d' as string]: `${w}px` }}>
        <Cover book={book} ribbon className="size-full rounded-[3px_5px_5px_3px] shadow-[6px_10px_18px_-6px_rgb(20_10_0/0.6)]" />
        {/* page block peeking out on the right */}
        <div className="absolute top-[2px] -right-[5px] bottom-[2px] w-[6px] rounded-r-[2px]" style={{ background: 'repeating-linear-gradient(0deg, #f6eddb 0 2px, #ddcfb2 2px 3px)' }} />
        {/* ribbon: clipped to the cover, slides down with progress */}
        <div className="absolute top-[-6px] right-[9%] w-[11px] overflow-hidden" style={{ height: height + 6 }}>
          <div className="h-full w-full transition-transform duration-700 ease-[cubic-bezier(.3,1.3,.5,1)] motion-reduce:transition-none"
            style={{ transform: `translateY(${(Math.max(0.06, p) - 1) * 100}%)`, background: 'linear-gradient(90deg, #a3202a, #d6434c 45%, #9c1f28)', clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 7px), 0 100%)', boxShadow: '1px 0 2px rgb(0 0 0 / 0.3)' }} />
        </div>
      </div>
      {/* the stand's lip */}
      <div className="absolute bottom-0 left-0 h-[7px] rounded-[2px]" style={{ width: w + 10, background: 'linear-gradient(180deg, #d9a56f, #8c5a34)' }} />
    </div>
  )
}

// ---------- decor (original drawings) ----------

export function Candle({ size = 56 }: { size?: number }) {
  return (
    <svg viewBox="0 0 40 70" width={size * 0.57} height={size} aria-hidden className="shrink-0 overflow-visible">
      <defs>
        <radialGradient id="cGlow"><stop offset="0" stopColor="#ffd27a" stopOpacity="0.75" /><stop offset="1" stopColor="#ffb347" stopOpacity="0" /></radialGradient>
        <linearGradient id="cWax" x1="0" x2="1"><stop offset="0" stopColor="#fff8ea" /><stop offset="0.6" stopColor="#f1e2c6" /><stop offset="1" stopColor="#d9c4a0" /></linearGradient>
        <radialGradient id="cFlame" cx="0.5" cy="0.75" r="0.7"><stop offset="0" stopColor="#fffbe8" /><stop offset="0.45" stopColor="#ffd56b" /><stop offset="1" stopColor="#f2802e" /></radialGradient>
      </defs>
      <circle cx="20" cy="14" r="26" fill="url(#cGlow)" className="loop" style={{ animation: 'glow 3.2s infinite', transformOrigin: '20px 14px' }} />
      <rect x="12" y="24" width="16" height="36" rx="3" fill="url(#cWax)" />
      <path d="M12 27 q4 3 8 0 q4 3 8 0" fill="none" stroke="#e4d2b0" strokeWidth="1.2" />
      <line x1="20" y1="24" x2="20" y2="19" stroke="#3d2d20" strokeWidth="1.3" />
      <g className="loop svg-box" style={{ animation: 'flicker 1.6s infinite', transformOrigin: '50% 100%' }}>
        <path d="M20 4 C24 11 25 15 20 20 C15 15 16 11 20 4 Z" fill="url(#cFlame)" />
      </g>
      <ellipse cx="20" cy="62" rx="15" ry="4" fill="#b98b4f" />
      <ellipse cx="20" cy="60.5" rx="15" ry="3.5" fill="#e0b46f" />
    </svg>
  )
}

export function Cat({ size = 64 }: { size?: number }) {
  return (
    <svg viewBox="0 0 70 64" width={size * 1.1} height={size} aria-hidden className="shrink-0 overflow-visible">
      <defs><linearGradient id="catFur" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stopColor="#f0b27a" /><stop offset="1" stopColor="#c57a43" /></linearGradient></defs>
      <g className="loop svg-box" style={{ animation: 'tail 3.4s infinite', transformOrigin: '0% 100%' }}>
        <path d="M44 58 C60 58 64 46 58 38" fill="none" stroke="#c57a43" strokeWidth="5" strokeLinecap="round" />
      </g>
      <path d="M14 62 C10 44 14 30 26 28 C38 26 46 40 46 62 Z" fill="url(#catFur)" />
      <path d="M20 40 q6 4 0 10 M36 38 q-6 5 0 11" stroke="#b56b36" strokeWidth="2" fill="none" opacity="0.6" />
      <circle cx="28" cy="20" r="13" fill="url(#catFur)" />
      <path d="M17 13 L16 1 L26 9 Z M39 13 L40 1 L30 9 Z" fill="#d48b52" />
      <path d="M18 11 L18 4 L23 9 Z M38 11 L38 4 L33 9 Z" fill="#f6c9a6" />
      <g className="loop svg-box" style={{ animation: 'blink 5s infinite', transformOrigin: '50% 50%' }}>
        <ellipse cx="23" cy="20" rx="2.3" ry="3" fill="#2d2418" />
        <ellipse cx="33" cy="20" rx="2.3" ry="3" fill="#2d2418" />
      </g>
      <path d="M26.5 25 L28 26.5 L29.5 25 Z" fill="#a8574a" />
      <path d="M28 26.5 q-2 2.5 -4 1.5 M28 26.5 q2 2.5 4 1.5" stroke="#6b3a26" strokeWidth="1" fill="none" />
      <path d="M16 24 h-8 M16 26.5 l-7 2 M40 24 h8 M40 26.5 l7 2" stroke="#fff4e6" strokeWidth="0.8" opacity="0.8" />
      <ellipse cx="22" cy="61" rx="6" ry="3" fill="#f6c9a6" /><ellipse cx="36" cy="61" rx="6" ry="3" fill="#f6c9a6" />
    </svg>
  )
}

export function Plant({ size = 70 }: { size?: number }) {
  return (
    <svg viewBox="0 0 60 80" width={size * 0.75} height={size} aria-hidden className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id="pPot" x1="0" x2="1"><stop offset="0" stopColor="#e39a6e" /><stop offset="1" stopColor="#a8562f" /></linearGradient>
        <linearGradient id="pLeaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9fd08a" /><stop offset="1" stopColor="#3f7d3a" /></linearGradient>
      </defs>
      <g className="loop svg-box" style={{ animation: 'sway 6s infinite', transformOrigin: '50% 100%' }}>
        {[[-34, 30, 1], [-12, 40, 1.1], [10, 42, 1.15], [30, 34, 1], [-50, 22, 0.8], [48, 22, 0.85]].map(([rot, len, k], i) => (
          <g key={i} transform={`translate(30 50) rotate(${rot})`}>
            <path d={`M0 0 Q2 ${-len / 2} 0 ${-len}`} stroke="#4c8a42" strokeWidth="1.4" fill="none" />
            <path d={`M0 ${-len} c${-9 * k} ${6 * k} ${-9 * k} ${16 * k} 0 ${20 * k} c${9 * k} ${-4 * k} ${9 * k} ${-14 * k} 0 ${-20 * k} Z`} fill="url(#pLeaf)" />
            <path d={`M0 ${-len} v${18 * k}`} stroke="#d7efc5" strokeWidth="0.6" opacity="0.7" />
          </g>
        ))}
      </g>
      <path d="M14 50 h32 l-4 28 h-24 Z" fill="url(#pPot)" />
      <rect x="11" y="47" width="38" height="7" rx="2" fill="#c9744a" />
      <rect x="11" y="47" width="38" height="2.5" rx="1.2" fill="#f0b18a" opacity="0.8" />
    </svg>
  )
}

/** Framed yearly goal: one little book mark per goal book, filled as they're finished. */
export function GoalFrame({ year, done, goal, onClick }: { year: number; done: number; goal: number | null; onClick?: () => void }) {
  const marks = Math.min(goal ?? 0, 24)
  const body = (
    <div className="rounded-[4px] p-[5px] shadow-[3px_6px_12px_-4px_rgb(20_10_0/0.55)]" style={{ background: 'linear-gradient(135deg, #e2b05f, #9b6a2e)' }}>
      <div className="rounded-[2px] bg-[#fbf4e4] px-2.5 py-2 text-center text-[#3d2d20] shadow-[inset_0_1px_3px_rgb(0_0_0/0.25)]">
        <p className="text-[10px] font-bold tracking-[0.12em] uppercase opacity-70">{year} goal</p>
        <p className="num text-lg leading-tight">{goal ? `${done} / ${goal}` : done}</p>
        <p className="text-[10px] font-medium opacity-80">{goal ? 'books' : done === 1 ? 'book read' : 'books read'}</p>
        {marks > 0 && (
          <div className="mx-auto mt-1 flex max-w-[84px] flex-wrap justify-center gap-[2px]" aria-hidden>
            {Array.from({ length: marks }, (_, i) => <span key={i} className="h-[7px] w-[4px] rounded-[1px]" style={{ background: i < done ? '#b0532f' : '#e3d6c1' }} />)}
          </div>
        )}
      </div>
    </div>
  )
  return onClick
    ? <button type="button" onClick={onClick} aria-label={`${year} reading goal: ${goal ? `${done} of ${count(goal, 'book')}` : count(done, 'book')}. Change goal`} className="shrink-0 rounded-md">{body}</button>
    : <div role="img" aria-label={`${year} reading goal: ${goal ? `${done} of ${count(goal, 'book')}` : count(done, 'book')}`} className="shrink-0">{body}</div>
}

/** Confetti and a little star burst when a book is finished. Transform and opacity only; hidden under reduced motion. */
export function Celebration() {
  const c = useStore((s) => s.celebrate)
  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (!c) return
    setShown(c.id)
    const id = setTimeout(() => setShown(null), 1800)
    return () => clearTimeout(id)
  }, [c])
  if (shown == null) return null
  const colors = ['#e9b872', '#d6434c', '#7fa65a', '#4f8fc0', '#f2c6a0', '#9a7bc8']
  return (
    <div key={shown} aria-hidden className="pointer-events-none absolute inset-0 z-20 grid place-items-center overflow-visible motion-reduce:hidden">
      {Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2
        const r = 90 + (i % 4) * 30
        return <span key={i} className="absolute block h-2.5 w-1.5 rounded-[1px]"
          style={{ background: colors[i % colors.length], animation: `pop ${1.1 + (i % 3) * 0.2}s cubic-bezier(.2,.7,.3,1) forwards`, '--dx': `${Math.cos(a) * r}px`, '--dy': `${Math.sin(a) * r - 30}px`, '--r': `${(i % 2 ? 1 : -1) * (120 + i * 20)}deg` } as CSSProperties} />
      })}
    </div>
  )
}

/** A wooden shelf. Books stand on the board; when they wrap, each row gets a board of its own. */
export function ShelfRow({ rowH, label, children, className = '' }: { rowH: number; label?: string; children: ReactNode; className?: string }) {
  const P = rowH + 14 // one row of books plus its board
  return (
    <div className={`relative pt-7 ${className}`}>
      {label && <p className="absolute top-0 left-3 z-10 rounded-md bg-[#e9cf9a] px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#4a3220] uppercase shadow-sm">{label}</p>}
      <div className="shelf-row flex flex-wrap gap-x-[3px] px-3 pb-[14px] [&>*]:flex [&>*]:items-end" style={{
        rowGap: 14, ['--row' as string]: `${rowH}px`,
        // board: a lit front edge, the wood, a dark underside; then the shadow it casts on the wall below
        backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${rowH}px, #e8bd8a ${rowH}px ${rowH + 2}px, #c48a57 ${rowH + 2}px ${rowH + 8}px, #9c663b ${rowH + 8}px ${rowH + 13}px, #6e4426 ${rowH + 13}px ${P}px),
          repeating-linear-gradient(180deg, rgb(25 12 4 / 0.45) 0, transparent 18px ${P}px)`,
        backgroundPosition: '0 0, 0 0', backgroundSize: `100% ${P}px, 100% ${P}px`,
      }}>
        {children}
      </div>
    </div>
  )
}
