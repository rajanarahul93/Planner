import type { DayKey } from './day'

export type BookStatus = 'want' | 'reading' | 'finished'
export const STATUS_LABEL: Record<BookStatus, string> = { want: 'Want to read', reading: 'Reading', finished: 'Finished' }

export interface Book {
  id: string
  title: string
  author: string
  pages: number
  /** Pages read so far, 0..pages. */
  page: number
  status: BookStatus
  addedAt: number
  finishedOn?: DayKey
  /** Pages read per local day. */
  log: Record<DayKey, number>
}

export const MAX_PAGES = 5000

/**
 * Move a book by `delta` pages, never past the last page or before the first.
 * Returns the pages actually moved and the updated book (finished when it reaches the end).
 */
export const movePages = (b: Book, delta: number, day: DayKey): { moved: number; book: Book } => {
  const moved = Math.max(-b.page, Math.min(b.pages - b.page, Math.trunc(delta)))
  if (!moved) return { moved, book: b }
  const page = b.page + moved
  const log = { ...b.log, [day]: Math.max(0, (b.log[day] ?? 0) + moved) }
  if (!log[day]) delete log[day]
  const done = page >= b.pages
  return {
    moved,
    book: { ...b, page, log, status: done ? 'finished' : b.status === 'finished' ? 'reading' : b.status, finishedOn: done ? (b.finishedOn ?? day) : undefined },
  }
}

export const finishedIn = (books: Book[], year: number) => books.filter((b) => b.status === 'finished' && b.finishedOn?.startsWith(`${year}-`))

/** Stable look for a book from its id: cover colours, pattern and spine size. Generated art only, never real covers. */
const COVERS = [
  ['#7a3b2e', '#e9b872'], ['#2f4f4f', '#d9c7a1'], ['#3b4a7a', '#f0c987'], ['#6b4c7a', '#f2d3c4'], ['#8a5a2b', '#f6e3b4'],
  ['#2e5e4e', '#f2c6a0'], ['#a24936', '#f7e1c6'], ['#355c7d', '#f8b195'], ['#4b3f72', '#c9e4ca'], ['#7b6d3a', '#fbeed7'],
  ['#5c3d2e', '#b8d8be'], ['#1f4e5f', '#f4d06f'],
] as const
export const PATTERNS = ['stripes', 'dots', 'arches', 'waves', 'diamonds', 'sun'] as const

export const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export const bookLook = (b: Pick<Book, 'id' | 'pages'>) => {
  const h = hash(b.id)
  const [base, ink] = COVERS[h % COVERS.length]
  return {
    base, ink,
    pattern: PATTERNS[(h >>> 4) % PATTERNS.length],
    /** spine height as a share of the shelf, and thickness in px from the page count */
    height: 0.74 + ((h >>> 8) % 24) / 100,
    thick: Math.round(Math.max(16, Math.min(44, 12 + b.pages / 22))),
    band: (h >>> 12) % 3,
  }
}
