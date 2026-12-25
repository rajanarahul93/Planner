import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { BookOpen, ChevronRight, Plus } from 'lucide-react'
import { Card } from '../cards/DayCards'
import { addDays, dayKey, parseDay } from '../lib/day'
import { useMedia } from '../lib/hooks'
import { finishedIn, type Book } from '../lib/library'
import { currentBookId, pref, useStore } from '../store'
import { Candle, Cat, Celebration, FaceOutBook, ShelfBook } from './Shelf'
import { count, plural } from '../lib/text'

/** Pages since a book's ribbon, logged here and onto the Read habit. */
export function LogPages({ book, compact, inputId }: { book: Book; compact?: boolean; inputId?: string }) {
  const logPages = useStore((s) => s.logPages)
  const left = book.pages - book.page
  const [n, setN] = useState('10')
  const id = inputId ?? `log-${book.id}${compact ? '-c' : ''}`
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = Math.round(Number(n))
    if (v >= 1) logPages(book.id, Math.min(v, left))
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <label htmlFor={id} className="sr-only">Pages read</label>
      <input id={id} type="number" inputMode="numeric" min={1} max={left} value={n} onChange={(e) => setN(e.target.value)}
        className="num h-11 w-16 rounded-2xl sm:w-20 border border-line bg-paper px-3 text-center text-ink" />
      <button className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft hover:brightness-105">
        <BookOpen size={17} aria-hidden /> Log pages
      </button>
    </form>
  )
}

export const useLibrary = () => {
  const books = useStore((s) => s.books)
  const prefs = useStore((s) => s.prefs)
  const all = Object.values(books)
  const year = new Date().getFullYear()
  const cid = currentBookId({ books, prefs })
  return {
    all, year,
    current: cid ? books[cid] : undefined,
    done: finishedIn(all, year).length,
    goal: pref<number | null>({ prefs }, `goal:${year}`, null),
  }
}

/** Pages read on each of the last 7 days. Desktop only: it fills the card beside the taller money and vision cards. */
function WeekBars({ books }: { books: Book[] }) {
  const today = dayKey()
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const pages = days.map((d) => books.reduce((s, b) => s + (b.log[d] ?? 0), 0))
  const max = Math.max(1, ...pages)
  return (
    <div className="mt-5 flex min-h-32 flex-1 flex-col border-t border-[#e6cfae] pt-4 max-sm:hidden">
      <p className="text-[13px] font-semibold text-ink-soft">This week · <span className="num">{pages.reduce((a, b) => a + b, 0)}</span> {plural(pages.reduce((a, b) => a + b, 0), 'page')}</p>
      <ol className="mt-2 flex flex-1 items-end gap-2" aria-label="Pages read per day this week">
        {days.map((d, i) => (
          <li key={d} className="flex h-full flex-1 flex-col items-center justify-end gap-1" aria-label={`${parseDay(d).toLocaleDateString(undefined, { weekday: 'long' })}: ${count(pages[i], 'page')}`}>
            <span className="num text-[11px] text-ink-soft" aria-hidden>{pages[i] || ''}</span>
            <span className="w-full max-w-10 rounded-t-lg bg-gradient-to-b from-[#d39a66] to-[#a86a3c] shadow-[inset_1px_1px_0_rgb(255_255_255/0.35)]" style={{ height: `${Math.max(pages[i] ? 8 : 3, (pages[i] / max) * 100)}%`, opacity: pages[i] ? 1 : 0.3 }} />
            <span className={`text-[11px] font-semibold ${d === today ? 'text-ink' : 'text-ink-soft'}`} aria-hidden>{parseDay(d).toLocaleDateString(undefined, { weekday: 'short' })}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Today: the current book face out with its ribbon, a short shelf, and one quick action. */
export function LibraryCard() {
  const { all, current, done, goal, year } = useLibrary()
  const phone = useMedia('(max-width: 639px)')
  const shelf = all.filter((b) => b.id !== current?.id)
    .sort((a, b) => (a.status === b.status ? b.addedAt - a.addedAt : a.status === 'reading' ? -1 : b.status === 'reading' ? 1 : a.status === 'want' ? -1 : 1))
    .slice(0, 9)
  const pct = current ? Math.round((current.page / current.pages) * 100) : 0
  return (
    <Card id="library-h" tint="library" className="md:col-span-2" title="Library"
      sub={goal ? `${done} of ${count(goal, 'book')} in ${year}` : `${count(done, 'book')} finished in ${year}`}
      action={<Link to="/app/library" className="flex min-h-11 items-center gap-0.5 rounded-full px-3 text-sm font-semibold text-ink-soft hover:bg-white/50">Open <ChevronRight size={16} aria-hidden /></Link>}>
      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end">
        {/* the little bookcase */}
        <div className="wood-wall relative flex min-w-0 flex-1 items-end gap-2 rounded-[20px] px-3 pt-4 pb-[14px] shadow-[inset_0_2px_10px_rgb(0_0_0/0.35)]">
          <Celebration />
          {current && <FaceOutBook book={current} height={phone ? 84 : 104} />}
          <div className="flex min-w-0 items-end gap-[3px]">
            {shelf.map((b, i) => <div key={b.id} className={i >= 4 ? 'max-sm:hidden' : i >= 6 ? 'max-lg:hidden' : ''}><ShelfBook book={b} scale={phone ? 0.58 : 0.72} /></div>)}
          </div>
          <div className="ml-auto flex items-end gap-1">
            <Candle size={phone ? 42 : 50} />
            <Cat size={phone ? 42 : 50} />
          </div>
          <div className="wood-board absolute inset-x-0 bottom-0 -z-0 h-[14px] rounded-b-[20px]" aria-hidden />
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 sm:flex-wrap">
        {current ? (
          <>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink-soft">Reading now</p>
              <p className="truncate font-serif text-xl leading-tight">{current.title}</p>
              <p className="text-sm text-ink-soft"><span className="num">p. {current.page} of {current.pages}</span> · <span className="num">{pct}%</span></p>
            </div>
            <LogPages book={current} compact />
          </>
        ) : all.length ? (
          <p className="text-sm text-ink-soft">No book open right now. <Link to="/app/library" className="font-semibold text-accent underline underline-offset-2">Pick one to read</Link></p>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft">Your shelves are waiting for their first book.</p>
            <Link to="/app/library?add=1" className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-accent-ink shadow-soft"><Plus size={17} aria-hidden /> Add a book</Link>
          </div>
        )}
      </div>
      {all.length > 0 && <WeekBars books={all} />}
    </Card>
  )
}
