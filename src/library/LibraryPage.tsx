import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { Pencil, Plus, Star, Trash2 } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { addDays, dayKey, parseDay } from '../lib/day'
import { useMedia } from '../lib/hooks'
import { finishedIn, MAX_PAGES, STATUS_LABEL, type Book, type BookStatus } from '../lib/library'
import { useStore } from '../store'
import { LogPages, useLibrary } from './Library'
import { Candle, Cat, Celebration, Cover, FaceOutBook, GoalFrame, Plant, ShelfBook, ShelfRow } from './Shelf'

const closeDialog = (el: Element | null) => el?.closest('dialog')?.close()

function BookDialog({ book, onClose }: { book?: Book; onClose: () => void }) {
  const saveBook = useStore((s) => s.saveBook)
  const [title, setTitle] = useState(book?.title ?? '')
  const [author, setAuthor] = useState(book?.author ?? '')
  const [pages, setPages] = useState(String(book?.pages ?? 300))
  const [page, setPage] = useState(String(book?.page ?? 0))
  const [status, setStatus] = useState<BookStatus>(book?.status ?? 'reading')
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    saveBook({ id: book?.id, title, author, pages: Number(pages), status, page: Number(page) })
    closeDialog(e.currentTarget)
  }
  return (
    <Modal title={book ? 'Edit book' : 'Add a book'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="mb-1 block text-sm font-semibold">Title</span>
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} autoFocus /></label>
        <label className="block"><span className="mb-1 block text-sm font-semibold">Author <span className="font-normal text-ink-soft">(optional)</span></span>
          <input className={field} value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={60} /></label>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Status</legend>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(STATUS_LABEL) as BookStatus[]).map((s) => (
              <label key={s} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border px-2 text-center text-sm font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${status === s ? 'border-accent bg-accent/10 text-ink' : 'border-line text-ink-soft'}`}>
                <input type="radio" name="status" className="sr-only" checked={status === s} onChange={() => setStatus(s)} />{STATUS_LABEL[s]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="mb-1 block text-sm font-semibold">Total pages</span>
            <input className={`${field} num`} type="number" inputMode="numeric" min={1} max={MAX_PAGES} value={pages} onChange={(e) => setPages(e.target.value)} required /></label>
          {status === 'reading' && (
            <label className="block"><span className="mb-1 block text-sm font-semibold">On page</span>
              <input className={`${field} num`} type="number" inputMode="numeric" min={0} max={Number(pages) || MAX_PAGES} value={page} onChange={(e) => setPage(e.target.value)} /></label>
          )}
        </div>
        <p className="text-xs text-ink-soft">Editing the page here doesn't add to your Read habit. Use "Log pages" for reading you've done.</p>
        <button className="h-12 w-full rounded-full bg-accent font-semibold text-accent-ink shadow-soft">{book ? 'Save' : 'Add to shelf'}</button>
      </form>
    </Modal>
  )
}

function GoalDialog({ year, goal, onClose }: { year: number; goal: number | null; onClose: () => void }) {
  const setGoal = useStore((s) => s.setGoal)
  const [n, setN] = useState(String(goal ?? 12))
  return (
    <Modal title={`${year} reading goal`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setGoal(year, Number(n)); closeDialog(e.currentTarget) }} className="space-y-4">
        <label className="block"><span className="mb-1 block text-sm font-semibold">Books to finish this year</span>
          <input className={`${field} num`} type="number" inputMode="numeric" min={1} max={500} value={n} onChange={(e) => setN(e.target.value)} autoFocus /></label>
        <div className="flex gap-2">
          <button className="h-12 flex-1 rounded-full bg-accent font-semibold text-accent-ink shadow-soft">Save goal</button>
          {goal && <button type="button" onClick={(e) => { setGoal(year, null); closeDialog(e.currentTarget) }} className="h-12 rounded-full border border-line px-5 font-semibold">Clear</button>}
        </div>
      </form>
    </Modal>
  )
}

function Details({ book, isCurrent, onEdit }: { book: Book; isCurrent: boolean; onEdit: () => void }) {
  const { setCurrentBook, deleteBook } = useStore()
  const pct = Math.round((book.page / book.pages) * 100)
  return (
    <section aria-label={`${book.title} details`} className="flex gap-4 rounded-[24px] bg-card p-4 shadow-soft md:p-5">
      <Cover book={book} className="h-36 w-[100px] shrink-0 rounded-[3px_5px_5px_3px] shadow-lift" style={{ ['--d' as string]: '100px' }} />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-[13px] font-semibold text-ink-soft">{isCurrent ? 'Current book' : STATUS_LABEL[book.status]}{book.finishedOn && ` · ${parseDay(book.finishedOn).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`}</p>
          <h2 className="font-serif text-2xl leading-tight">{book.title}</h2>
          {book.author && <p className="text-sm text-ink-soft">{book.author}</p>}
        </div>
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-paper-2"><div className="h-full origin-left rounded-full bg-accent transition-transform" style={{ transform: `scaleX(${book.page / book.pages})` }} /></div>
          <p className="mt-1 text-sm text-ink-soft"><span className="num">{book.page} of {book.pages}</span> pages · <span className="num">{pct}%</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          {book.status === 'reading' && <LogPages book={book} />}
          {!isCurrent && book.status !== 'finished' && (
            <button onClick={() => setCurrentBook(book.id)} className="flex h-11 items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-semibold"><Star size={16} aria-hidden /> {book.status === 'want' ? 'Start reading' : 'Make current'}</button>
          )}
          <button onClick={onEdit} className="flex h-11 items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-semibold"><Pencil size={16} aria-hidden /> Edit</button>
          <button onClick={() => deleteBook(book.id)} className="flex h-11 items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-[#8f3b22]"><Trash2 size={16} aria-hidden /> Delete</button>
        </div>
      </div>
    </section>
  )
}

/** Pages read on each of the last 14 days, summed over all books. */
function RecentReading({ books }: { books: Book[] }) {
  const today = dayKey()
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13))
  const pages = days.map((d) => books.reduce((s, b) => s + (b.log[d] ?? 0), 0))
  const max = Math.max(1, ...pages)
  const total = pages.reduce((a, b) => a + b, 0)
  return (
    <section aria-labelledby="recent-h" className="rounded-[24px] bg-card p-4 shadow-soft md:p-5">
      <h2 id="recent-h" className="font-serif text-2xl">Last 14 days</h2>
      <p className="text-sm text-ink-soft"><span className="num">{total}</span> pages read</p>
      <ol className="mt-3 flex h-28 items-end gap-1" aria-label="Pages read per day">
        {days.map((d, i) => (
          <li key={d} className="flex h-full flex-1 flex-col items-center justify-end gap-1" aria-label={`${parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}: ${pages[i]} pages`}>
            <span className="w-full max-w-5 rounded-t-md bg-[#c48a57]" style={{ height: `${Math.max(pages[i] ? 6 : 2, (pages[i] / max) * 100)}%`, opacity: pages[i] ? 1 : 0.35 }} />
            <span className="text-[10px] text-ink-soft" aria-hidden>{parseDay(d).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function LibraryPage() {
  const { all, current, done, goal, year } = useLibrary()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Book | 'new' | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const phone = useMedia('(max-width: 639px)')
  useEffect(() => { if (params.get('add')) { setEditing('new'); setParams({}, { replace: true }) } }, [params, setParams])

  const scale = phone ? 0.74 : 1
  const rowH = Math.round(150 * scale) + 6
  const by = (s: BookStatus) => all.filter((b) => b.status === s && b.id !== current?.id).sort((a, b) => s === 'finished' ? (b.finishedOn ?? '').localeCompare(a.finishedOn ?? '') : b.addedAt - a.addedAt)
  const sel = (selected && all.find((b) => b.id === selected)) || current
  const spine = (b: Book) => <div key={b.id}><ShelfBook book={b} scale={scale} open={selected === b.id} onPress={() => setSelected(selected === b.id ? null : b.id)} /></div>
  const thisYear = finishedIn(all, year).sort((a, b) => (b.finishedOn ?? '').localeCompare(a.finishedOn ?? ''))

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Library</h1>
          <p className="text-ink-soft">{all.length ? `${all.length} ${all.length === 1 ? 'book' : 'books'} · ${all.filter((b) => b.status === 'reading').length} reading · ${done} finished in ${year}` : 'Shelves for what you read and want to read.'}</p>
        </div>
        <button onClick={() => setEditing('new')} className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Add book</button>
      </header>

      {/* the bookcase */}
      <section aria-label="Bookshelves" className="wood-wall relative space-y-6 rounded-[28px] p-3 pt-6 shadow-[inset_0_3px_16px_rgb(0_0_0/0.4),0_14px_30px_-14px_rgb(46_36_25/0.5)] md:p-5 md:pt-8">
        <Celebration />
        <ShelfRow rowH={rowH} label="Reading">
          {current && <FaceOutBook book={current} height={Math.round(140 * scale)} />}
          {by('reading').map(spine)}
          {!current && !by('reading').length && <p className="self-center py-6 text-sm text-[#f3dfc4]">Nothing on the go. Start a book from below, or add one.</p>}
          <div className="ml-auto flex items-end gap-2"><Candle size={phone ? 52 : 66} /><Cat size={phone ? 54 : 70} /></div>
        </ShelfRow>
        <ShelfRow rowH={rowH} label="Want to read">
          {by('want').map(spine)}
          {!by('want').length && <p className="self-center py-6 text-sm text-[#f3dfc4]">Books you'd like to read will wait here.</p>}
          <div className="ml-auto"><Plant size={phone ? 70 : 92} /></div>
        </ShelfRow>
        <ShelfRow rowH={rowH} label="Finished">
          {by('finished').map(spine)}
          {!by('finished').length && <p className="self-center py-6 text-sm text-[#f3dfc4]">Finished books come to rest here.</p>}
          <div className="mb-1 ml-auto"><GoalFrame year={year} done={done} goal={goal} onClick={() => setGoalOpen(true)} /></div>
        </ShelfRow>
      </section>

      {!all.length ? (
        <section className="rounded-[24px] bg-card p-6 text-center shadow-soft">
          <h2 className="font-serif text-3xl">Your shelves are waiting</h2>
          <p className="mx-auto mt-1 max-w-md text-ink-soft">Add the book you're reading now. Pages you log here also count towards your Read habit.</p>
          <button onClick={() => setEditing('new')} className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Add your first book</button>
        </section>
      ) : (
        <div className="grid gap-4 md:gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-4 md:space-y-6">
            {sel ? <Details book={sel} isCurrent={sel.id === current?.id} onEdit={() => setEditing(sel)} />
              : <p className="rounded-[24px] bg-card p-5 text-ink-soft shadow-soft">Tap a book on the shelf to see it here.</p>}
            <RecentReading books={all} />
          </div>
          <section aria-labelledby="year-h" className="rounded-[24px] bg-card p-4 shadow-soft md:p-5">
            <h2 id="year-h" className="font-serif text-2xl">Finished in {year}</h2>
            <p className="text-sm text-ink-soft">{goal ? `${done} of ${goal} books` : `${done} ${done === 1 ? 'book' : 'books'}`} · <button onClick={() => setGoalOpen(true)} className="min-h-11 font-semibold text-accent underline underline-offset-2">{goal ? 'Change goal' : 'Set a goal'}</button></p>
            {thisYear.length ? (
              <ol className="mt-2 divide-y divide-line">
                {thisYear.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-2">
                    <Cover book={b} className="h-12 w-8 shrink-0 rounded-[2px]" style={{ ['--d' as string]: '32px' }} />
                    <div className="min-w-0 flex-1"><p className="truncate font-semibold">{b.title}</p><p className="truncate text-sm text-ink-soft">{b.author}</p></div>
                    <p className="num text-sm text-ink-soft">{parseDay(b.finishedOn!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-3 text-ink-soft">No books finished yet this year. The first one gets a little celebration.</p>}
          </section>
        </div>
      )}
      {editing && <BookDialog book={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {goalOpen && <GoalDialog year={year} goal={goal} onClose={() => setGoalOpen(false)} />}
    </div>
  )
}
