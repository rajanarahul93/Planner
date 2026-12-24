import { useState } from 'react'
import { Pencil, Pin, PinOff, Plus, Search, StickyNote, Trash2 } from 'lucide-react'
import { field } from '../cards/HabitDialog'
import type { Note } from '../lib/plans'
import { useStore } from '../store'

const TINTS = ['#fff6d8', '#e9f3e1', '#f9e6e1', '#e7ecf8', '#f3e8f6']
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })

function NoteCard({ n, i }: { n: Note; i: number }) {
  const { saveNote, deleteNote } = useStore()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(n.text)
  return (
    <li className="relative flex flex-col rounded-[6px_20px_20px_20px] p-4 shadow-[inset_1px_1px_0_#fff,0_8px_18px_-10px_rgb(46_36_25/0.45)]"
      style={{ background: TINTS[i % TINTS.length], transform: `rotate(${((i * 37) % 3) - 1}deg)` }}>
      {n.pinned && <span aria-hidden className="absolute -top-2 left-1/2 size-4 -translate-x-1/2 rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff9d84,#c4472f)] shadow-[0_2px_3px_rgb(0_0_0/0.3)]" />}
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { saveNote({ id: n.id, text }); setEditing(false) } }} className="flex flex-1 flex-col gap-2">
          <label htmlFor={`note-${n.id}`} className="sr-only">Edit note</label>
          <textarea id={`note-${n.id}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={4}
            onKeyDown={(e) => { if (e.key === 'Escape') { setText(n.text); setEditing(false) } }}
            className="w-full flex-1 resize-y rounded-xl border border-line bg-white/70 p-2 text-[16px]" />
          <div className="flex gap-2">
            <button className="h-11 rounded-full bg-accent px-4 font-semibold text-accent-ink">Save</button>
            <button type="button" onClick={() => { setText(n.text); setEditing(false) }} className="h-11 rounded-full px-4 font-semibold hover:bg-black/5">Cancel</button>
          </div>
        </form>
      ) : (
        <p className="flex-1 break-words whitespace-pre-wrap">{n.text}</p>
      )}
      <div className="mt-2 flex items-center gap-0.5">
        <span className="mr-auto text-xs text-ink-soft">{when(n.updated)}</span>
        <button onClick={() => saveNote({ id: n.id, text: n.text, pinned: !n.pinned })} aria-pressed={n.pinned} aria-label={n.pinned ? 'Unpin note' : 'Pin note'} className="grid size-11 place-items-center rounded-full hover:bg-black/5">{n.pinned ? <PinOff size={17} aria-hidden /> : <Pin size={17} aria-hidden />}</button>
        {!editing && <button onClick={() => setEditing(true)} aria-label="Edit note" className="grid size-11 place-items-center rounded-full hover:bg-black/5"><Pencil size={16} aria-hidden /></button>}
        <button onClick={() => deleteNote(n.id)} aria-label="Delete note" className="grid size-11 place-items-center rounded-full text-[#8f3b22] hover:bg-black/5"><Trash2 size={16} aria-hidden /></button>
      </div>
    </li>
  )
}

export default function NotesPage() {
  const notes = useStore((s) => s.notes)
  const saveNote = useStore((s) => s.saveNote)
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState('')
  const all = Object.values(notes).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length ? all.filter((n) => words.every((w) => n.text.toLowerCase().includes(w))) : all
  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Notes</h1>
          <p className="text-ink-soft">{all.length ? `${all.length} ${all.length === 1 ? 'note' : 'notes'}` : 'Little things worth keeping'}</p>
        </div>
        {all.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search size={18} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-soft" />
            <label htmlFor="note-search" className="sr-only">Search notes</label>
            <input id="note-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" className={`${field} pl-10`} />
          </div>
        )}
      </header>
      <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { saveNote({ text: draft }); setDraft('') } }} className="flex items-end gap-2 rounded-[24px] bg-card p-3 shadow-soft">
        <label htmlFor="new-note" className="sr-only">New note</label>
        <textarea id="new-note" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} rows={1} placeholder="Write a note…"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }}
          className="field-sizing-content max-h-60 min-h-12 flex-1 resize-none rounded-2xl bg-paper px-3 py-3 text-[16px]" />
        <button disabled={!draft.trim()} aria-label="Add note" className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-ink shadow-soft disabled:opacity-40"><Plus size={20} aria-hidden /></button>
      </form>
      {!all.length ? (
        <section className="grid place-items-center rounded-[28px] bg-card px-6 py-14 text-center shadow-soft">
          <StickyNote size={36} aria-hidden className="text-accent" />
          <h2 className="mt-3 font-serif text-3xl">No notes yet</h2>
          <p className="mt-1 max-w-sm text-ink-soft">Write one above, or start a line in quick capture on Today with "note:".</p>
        </section>
      ) : shown.length ? (
        <ul className="grid grid-cols-1 gap-5 px-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={words.length ? `${shown.length} matching notes` : 'Notes'}>
          {shown.map((n, i) => <NoteCard key={n.id} n={n} i={i} />)}
        </ul>
      ) : (
        <p className="rounded-2xl border-2 border-dashed border-line p-6 text-center text-ink-soft" role="status">No notes match "{q.trim()}".</p>
      )}
    </div>
  )
}
