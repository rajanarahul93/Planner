import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, parseDay, type DayKey } from '../lib/day'
import { useToday } from '../lib/hooks'
import { MOODS } from '../lib/wellbeing'
import { Face } from '../cards/DayCards'

const MOOD_COLOR = Object.fromEntries(MOODS.map((m) => [m.mood, m.color])) as Record<number, string>
import { useStore } from '../store'
import { JOURNAL_TYPED, JOURNAL_WARN } from '../sync/limits'

const LINE = 32 // px between ruled lines; the text sits on them
const draftKey = (day: DayKey) => `hb:journal-draft:${day}`
const longDay = (d: DayKey) => parseDay(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

type Draft = { text: string; good: string[] }
const blank: Draft = { text: '', good: ['', '', ''] }

/**
 * One day's page. What you type is kept in this tab (and in localStorage, so a reload or crash
 * mid-sentence loses nothing) and saved shortly after you pause. If another tab saved the same
 * day first, its words are kept below yours rather than overwritten either way.
 */
function Page({ day }: { day: DayKey }) {
  const row = useStore((s) => s.journal[day])
  const saveJournal = useStore((s) => s.saveJournal)
  const stored: Draft = row ? { text: row.text, good: row.good } : blank
  const [draft, setDraft] = useState<Draft>(() => {
    try { const b = localStorage.getItem(draftKey(day)); if (b) return JSON.parse(b) as Draft } catch { /* private mode */ }
    return stored
  })
  const [status, setStatus] = useState<'saved' | 'saving' | 'idle'>('idle')
  const mine = useRef(JSON.stringify(stored)) // the last version this tab saved or accepted
  const pending = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(draft)
  latest.current = draft

  const save = async () => {
    clearTimeout(timer.current)
    const d = latest.current
    if (JSON.stringify(d) === mine.current) { pending.current = false; return }
    pending.current = true
    setStatus('saving')
    let ok = await saveJournal(day, d.text, d.good)
    if (!ok) {
      // another tab wrote this day first: keep both texts, ours first, then save again over the fresh row
      const theirs = useStore.getState().journal[day]
      const merged: Draft = { text: theirs && !d.text.includes(theirs.text) ? `${d.text}\n\n${theirs.text}`.trim() : d.text, good: d.good.map((g, i) => g || theirs?.good[i] || '') }
      setDraft(merged); latest.current = merged
      ok = await saveJournal(day, merged.text, merged.good)
    }
    if (ok) {
      mine.current = JSON.stringify(latest.current)
      try { localStorage.removeItem(draftKey(day)) } catch { /* ignore */ }
    }
    pending.current = false
    setStatus(ok ? 'saved' : 'idle')
  }

  // a backup from before a reload: save it now
  useEffect(() => { if (JSON.stringify(draft) !== mine.current) save() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // changes from elsewhere (undo, another tab) show here unless we're mid-save
  useEffect(() => {
    const s = JSON.stringify(stored)
    if (pending.current || s === mine.current) return
    if (JSON.stringify(latest.current) !== mine.current) return // unsaved typing here wins; save() will merge
    mine.current = s
    setDraft(stored)
  }, [row]) // eslint-disable-line react-hooks/exhaustive-deps
  // leaving the page or tab saves at once
  useEffect(() => {
    const flush = () => { if (JSON.stringify(latest.current) !== mine.current) save() }
    addEventListener('pagehide', flush)
    return () => { removeEventListener('pagehide', flush); flush() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const change = (d: Draft) => {
    setDraft(d); latest.current = d
    try { localStorage.setItem(draftKey(day), JSON.stringify(d)) } catch { /* storage full or private: the debounced save still runs */ }
    clearTimeout(timer.current)
    timer.current = setTimeout(save, 600)
    setStatus('idle')
  }

  // the page grows with the text, always a whole number of lines and at least eleven
  const area = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.max(11, Math.ceil(el.scrollHeight / LINE)) * LINE}px`
  }, [draft.text])

  const words = draft.text.trim() ? draft.text.trim().split(/\s+/).length : 0
  return (
    <article aria-labelledby="entry-h" className="paper relative overflow-hidden rounded-[6px_28px_28px_6px] shadow-lift">
      <div aria-hidden className="absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-[#e0cfb3] to-transparent" />
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-6 pt-6 pl-14 md:px-10 md:pl-20">
        <h2 id="entry-h" className="font-serif text-2xl md:text-3xl">{longDay(day)}</h2>
        <p className="text-sm text-ink-soft" aria-live="polite">
          {status === 'saving' ? 'Saving…' : status === 'saved' ? `Saved · ${words} ${words === 1 ? 'word' : 'words'}` : words ? `${words} ${words === 1 ? 'word' : 'words'}` : ''}
        </p>
      </header>
      <label htmlFor="entry" className="sr-only">Journal entry for {longDay(day)}</label>
      <textarea ref={area} id="entry" value={draft.text} onChange={(e) => change({ ...draft, text: e.target.value })} onBlur={save}
        maxLength={Math.max(JOURNAL_TYPED, draft.text.length)} placeholder="How was the day? Write anything." aria-describedby={draft.text.length >= JOURNAL_WARN ? 'entry-long' : undefined}
        className="lined block min-h-[352px] w-full resize-none bg-transparent px-6 pl-14 text-[17px] focus:outline-none md:px-10 md:pl-20"
        style={{ lineHeight: `${LINE}px`, paddingTop: LINE / 2, paddingBottom: LINE / 2 }} />
      {draft.text.length >= JOURNAL_WARN && (
        <p id="entry-long" role="status" className="mx-6 mb-3 rounded-2xl bg-[#fdf0da] p-3 text-sm md:mx-10">
          This page is getting long: {draft.text.length.toLocaleString('en')} of {JOURNAL_TYPED.toLocaleString('en')} characters. A page stops there; a note can hold the rest.
        </p>
      )}
      <fieldset className="border-t border-dashed border-[#d9c7a8] px-6 pt-4 pb-6 pl-14 md:px-10 md:pl-20">
        <legend className="sr-only">Three good things</legend>
        <p aria-hidden className="mb-2 font-serif text-xl">Three good things</p>
        <ol className="space-y-1">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3">
              <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f3e3c4] text-sm font-semibold text-[#8a6332]">{i + 1}</span>
              <label htmlFor={`good-${i}`} className="sr-only">Good thing {i + 1}</label>
              <input id={`good-${i}`} value={draft.good[i] ?? ''} maxLength={200} onBlur={save}
                onChange={(e) => change({ ...draft, good: draft.good.map((g, j) => (j === i ? e.target.value : g)) })}
                className="h-11 min-w-0 flex-1 border-b border-[#d9c7a8] bg-transparent text-[16px] focus:border-accent focus:outline-none" />
            </li>
          ))}
        </ol>
      </fieldset>
    </article>
  )
}

function MonthGrid({ month, day, today, onPick, onMonth }: { month: string; day: DayKey; today: DayKey; onPick: (d: DayKey) => void; onMonth: (m: string) => void }) {
  const moods = useStore((s) => s.moods)
  const journal = useStore((s) => s.journal)
  const first = `${month}-01`
  const lead = (parseDay(first).getDay() + 6) % 7 // Monday first
  const [y, m] = month.split('-').map(Number)
  const n = new Date(y, m, 0).getDate()
  const shift = (k: number) => { const d = new Date(y, m - 1 + k, 1); onMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const label = parseDay(first).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <section aria-labelledby="month-h" className="rounded-[24px] bg-card p-4 shadow-soft">
      <div className="flex items-center justify-between">
        <h2 id="month-h" className="font-serif text-2xl">{label}</h2>
        <div className="flex">
          <button onClick={() => shift(-1)} aria-label="Previous month" className="grid size-11 place-items-center rounded-full hover:bg-paper-2"><ChevronLeft size={20} aria-hidden /></button>
          <button onClick={() => shift(1)} disabled={month >= today.slice(0, 7)} aria-label="Next month" className="grid size-11 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-30"><ChevronRight size={20} aria-hidden /></button>
        </div>
      </div>
      <div aria-hidden className="mt-2 grid grid-cols-7 text-center text-xs font-semibold text-ink-soft">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <ol className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <li key={`x${i}`} aria-hidden />)}
        {Array.from({ length: n }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`
          const mood = moods[d]?.mood
          const wrote = !!journal[d]
          const future = d > today
          return (
            <li key={d}>
              <button onClick={() => onPick(d)} disabled={future} aria-current={d === day ? 'date' : undefined}
                aria-label={`${longDay(d)}${mood ? `, mood ${MOODS.find((x) => x.mood === mood)?.label}` : ''}${wrote ? ', has an entry' : ''}`}
                className={`relative grid aspect-square w-full min-h-11 place-items-center rounded-xl text-sm font-medium disabled:opacity-35 ${d === day ? 'ring-2 ring-accent ring-offset-2 ring-offset-card' : ''} ${d === today ? 'font-bold' : ''}`}
                style={{ background: mood ? MOOD_COLOR[mood] : 'rgb(46 36 25 / 0.05)', boxShadow: mood ? 'inset 1px 1px 0 rgb(255 255 255 / 0.6)' : undefined }}>
                <span className="num absolute top-1 left-1.5 text-[12px] leading-none">{i + 1}</span>
                {mood && <span aria-hidden className="mt-2 block size-[55%] max-w-7"><Face mood={mood as 1 | 2 | 3 | 4 | 5} /></span>}
                {wrote && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-ink/60" />}
              </button>
            </li>
          )
        })}
      </ol>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft" aria-label="Mood colours">
        {MOODS.map((x) => <li key={x.mood} className="flex items-center gap-1"><span aria-hidden className="size-4"><Face mood={x.mood} /></span>{x.label}</li>)}
        <li className="flex items-center gap-1"><span aria-hidden className="size-1.5 rounded-full bg-ink/60" />Entry written</li>
      </ul>
    </section>
  )
}

export default function JournalPage() {
  const today = useToday()
  const [params, setParams] = useSearchParams()
  const asked = params.get('day')
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today
  const [month, setMonth] = useState(day.slice(0, 7))
  useEffect(() => setMonth(day.slice(0, 7)), [day])
  const pick = (d: DayKey) => setParams(d === today ? {} : { day: d })
  const entries = Object.keys(useStore((s) => s.journal)).length

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Journal</h1>
          <p className="text-ink-soft">{entries ? `${entries} ${entries === 1 ? 'page' : 'pages'} written` : 'Your first page is waiting'}</p>
        </div>
        <nav aria-label="Day" className="flex items-center gap-1 rounded-full bg-card p-1 shadow-soft">
          <button onClick={() => pick(addDays(day, -1))} aria-label="Previous day" className="grid size-11 place-items-center rounded-full hover:bg-paper-2"><ChevronLeft size={20} aria-hidden /></button>
          <button onClick={() => pick(today)} disabled={day === today} className="h-11 rounded-full px-3 font-semibold hover:bg-paper-2 disabled:opacity-40">Today</button>
          <button onClick={() => pick(addDays(day, 1))} disabled={day >= today} aria-label="Next day" className="grid size-11 place-items-center rounded-full hover:bg-paper-2 disabled:opacity-30"><ChevronRight size={20} aria-hidden /></button>
        </nav>
      </header>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-6">
        {/* future days can't be opened: the day is clamped to today, and the store refuses them too */}
        <Page key={day} day={day} />
        <MonthGrid month={month} day={day} today={today} onPick={pick} onMonth={setMonth} />
      </div>
    </div>
  )
}
