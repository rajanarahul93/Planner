import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowLeft, ArrowRight, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { useMedia } from '../lib/hooks'
import { ARTS, PHOTO_TYPES, preparePhoto, STORAGE_FULL, type PhotoRow, type VisionItem } from '../lib/vision'
import { useStore } from '../store'
import { AccountDB, db } from '../db'
import { Art, Polaroid, sortedVision, usePhotoUrl } from './Vision'

const CARD = 220
const ROW = 340
const btn = 'grid size-11 place-items-center rounded-full text-[#4a3f35] hover:bg-black/5 disabled:opacity-30'

function VisionDialog({ item, onClose }: { item?: VisionItem; onClose: () => void }) {
  const save = useStore((s) => s.saveVision)
  const stored = useStore((s) => (item?.photoId ? s.photos[item.photoId] : undefined))
  const [title, setTitle] = useState(item?.title ?? '')
  const [step, setStep] = useState(item?.step ?? '')
  const [progress, setProgress] = useState(item?.progress ?? 0)
  const [art, setArt] = useState(item?.art ?? 'mountain')
  const [photo, setPhoto] = useState<Omit<PhotoRow, 'id'> | null | undefined>(undefined) // undefined: keep what's stored
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = photo === undefined ? stored : photo ?? undefined
  const url = usePhotoUrl(useMemo(() => (shown ? { id: '', ...shown } : undefined), [shown]))
  const pick = async (f: File | undefined) => {
    if (!f) return
    setError(''); setBusy(true)
    try { setPhoto(await preparePhoto(f)) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const dlg = e.currentTarget.closest('dialog')
    setBusy(true)
    const ok = await save({ id: item?.id, title, step, progress, art }, photo)
    setBusy(false)
    if (ok) dlg?.close()
    else setError(STORAGE_FULL)
  }
  return (
    <Modal title={item ? 'Edit dream' : 'Pin a dream'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className="mb-1 block text-sm font-semibold">Dream</span>
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={50} autoFocus placeholder="e.g. See the backwaters" /></label>
        <label className="block"><span className="mb-1 block text-sm font-semibold">Next step</span>
          <input className={field} value={step} onChange={(e) => setStep(e.target.value)} maxLength={80} placeholder="e.g. Save ₹5,000 for the trip" /></label>
        <label className="block"><span className="mb-1 flex justify-between text-sm font-semibold">Progress <span className="num">{progress}%</span></span>
          <input type="range" min={0} max={100} step={5} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="h-11 w-full accent-[#7fa65a]" /></label>
        <div>
          <p className="mb-1 text-sm font-semibold">Picture</p>
          <div className="flex items-start gap-3">
            <div className="aspect-[5/4] w-28 shrink-0 overflow-hidden rounded-lg bg-paper-2 shadow-inner">{url ? <img src={url} alt="Chosen photo" className="size-full object-cover" /> : <Art id={art} className="size-full" />}</div>
            <div className="flex flex-wrap gap-2">
              <label className="flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus">
                <ImagePlus size={17} aria-hidden /> {shown ? 'Change photo' : 'Add a photo'}
                <input type="file" accept={PHOTO_TYPES.join(',')} className="sr-only" disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              {shown && <button type="button" onClick={() => setPhoto(null)} className="flex h-11 items-center gap-1.5 rounded-full border border-line px-4 text-sm font-semibold"><X size={16} aria-hidden /> Use a drawing</button>}
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-soft">{db instanceof AccountDB
            ? 'Photos are shrunk to 1600px, without location data. A smaller copy syncs to your other devices.'
            : 'Photos are shrunk to 1600px and saved only on this device, without location data.'}</p>
          <p role="alert" className="mt-1 text-sm font-semibold text-[#8f3b22]">{error}</p>
        </div>
        {!shown && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Or a drawing</legend>
            <div className="grid grid-cols-3 gap-2">
              {ARTS.map((a) => (
                <label key={a.id} className={`cursor-pointer overflow-hidden rounded-xl border-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${art === a.id ? 'border-accent' : 'border-transparent'}`}>
                  <input type="radio" name="art" className="sr-only" checked={art === a.id} onChange={() => setArt(a.id)} />
                  <Art id={a.id} className="block aspect-[5/4] w-full" />
                  <span className="block bg-paper py-1 text-center text-xs font-semibold">{a.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <button disabled={busy} className="h-12 w-full rounded-full bg-accent font-semibold text-accent-ink shadow-soft disabled:opacity-60">{busy ? 'Saving…' : item ? 'Save' : 'Pin to the board'}</button>
      </form>
    </Modal>
  )
}

function Tools({ v, first, last, onEdit }: { v: VisionItem; first: boolean; last: boolean; onEdit: () => void }) {
  const { swapVision, deleteVision } = useStore()
  return (
    <div className="mt-1 -mb-1 flex justify-between">
      <button onClick={() => swapVision(v.id, -1)} disabled={first} aria-label={`Move ${v.title} earlier`} className={btn}><ArrowLeft size={17} aria-hidden /></button>
      <button onClick={() => swapVision(v.id, 1)} disabled={last} aria-label={`Move ${v.title} later`} className={btn}><ArrowRight size={17} aria-hidden /></button>
      <button onClick={onEdit} aria-label={`Edit ${v.title}`} className={btn}><Pencil size={16} aria-hidden /></button>
      <button onClick={() => deleteVision(v.id)} aria-label={`Remove ${v.title}`} className={`${btn} text-[#8f3b22]`}><Trash2 size={16} aria-hidden /></button>
    </div>
  )
}

/** Desktop: polaroids sit where you drop them. Drag with the mouse, or focus one and use the arrow keys. */
function Board({ list, onEdit }: { list: VisionItem[]; onEdit: (v: VisionItem) => void }) {
  const move = useStore((s) => s.moveVision)
  const ref = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(1000)
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  const cols = Math.max(2, Math.floor((W - 20) / (CARD + 40)))
  const place = (v: VisionItem, i: number) => {
    const col = i % cols
    const left = v.x != null ? v.x * W : 24 + col * ((W - 48 - CARD) / Math.max(1, cols - 1))
    const top = v.y ?? 30 + Math.floor(i / cols) * ROW + (col % 2) * 26
    return { left: Math.max(0, Math.min(W - CARD, left)), top: Math.max(0, top) }
  }
  const spots = list.map(place)
  const height = Math.max(560, ...spots.map((p) => p.top + ROW + 20))
  const drag = useRef<{ id: string; x: number; y: number; el: HTMLElement; moved: boolean } | null>(null)

  const down = (e: PointerEvent<HTMLElement>, v: VisionItem) => {
    if (e.button !== 0 || (e.target as Element).closest('button, a, input')) return
    drag.current = { id: v.id, x: e.clientX, y: e.clientY, el: e.currentTarget, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveTo = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    d.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.04)`
    d.el.style.zIndex = '30'
  }
  const up = (e: PointerEvent<HTMLElement>, i: number) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    d.el.style.transform = ''
    d.el.style.zIndex = ''
    if (!d.moved) return
    const p = spots[i]
    const left = Math.max(0, Math.min(W - CARD, p.left + e.clientX - d.x))
    move(d.id, left / W, Math.max(0, Math.round(p.top + e.clientY - d.y)))
  }
  const keys = (e: KeyboardEvent<HTMLElement>, v: VisionItem, i: number) => {
    if (e.target !== e.currentTarget) return
    const step = e.shiftKey ? 96 : 24
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const p = spots[i]
    move(v.id, Math.max(0, Math.min(W - CARD, p.left + d[0])) / W, Math.max(0, p.top + d[1]))
  }

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {list.map((v, i) => (
        <div key={v.id} tabIndex={0} role="group" aria-roledescription="polaroid" aria-label={`${v.title}, ${v.progress}%`} aria-describedby="board-hint"
          className="group absolute cursor-grab touch-none rounded-sm outline-offset-8 transition-[left,top] duration-300 active:cursor-grabbing motion-reduce:transition-none"
          style={{ left: spots[i].left, top: spots[i].top, width: CARD, zIndex: i + 1 }}
          onPointerDown={(e) => down(e, v)} onPointerMove={moveTo} onPointerUp={(e) => up(e, i)} onPointerCancel={(e) => up(e, i)} onKeyDown={(e) => keys(e, v, i)}>
          <Polaroid item={v} width={CARD} style={{ fontSize: 13 }}>
            <div className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <Tools v={v} first={i === 0} last={i === list.length - 1} onEdit={() => onEdit(v)} />
            </div>
          </Polaroid>
        </div>
      ))}
    </div>
  )
}

export default function VisionPage() {
  const vision = useStore((s) => s.vision)
  const list = sortedVision(vision)
  const desktop = useMedia('(min-width: 768px)')
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<VisionItem | 'new' | null>(null)
  useEffect(() => { if (params.get('add')) { setEditing('new'); setParams({}, { replace: true }) } }, [params, setParams])
  const done = list.filter((v) => v.progress >= 100).length

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-4xl md:text-5xl">Vision board</h1>
          <p className="text-ink-soft">{list.length ? `${list.length} ${list.length === 1 ? 'dream' : 'dreams'} pinned · ${done} done` : 'Pin pictures of what you are working towards.'}</p>
        </div>
        <button onClick={() => setEditing('new')} className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Pin a dream</button>
      </header>
      <section aria-label="Board" className="cork rounded-[28px] p-4 md:p-6">
        <p id="board-hint" className="sr-only">Drag to move it, or use the arrow keys. Hold Shift to move further.</p>
        {!list.length ? (
          <div className="grid min-h-[420px] place-items-center">
            <div className="max-w-sm rounded-sm bg-[#fffdf8]/85 p-6 text-center shadow-soft" style={{ rotate: '-1.5deg' }}>
              <h2 className="font-serif text-3xl">An empty board</h2>
              <p className="mt-1 text-ink-soft">Add a photo or one of the drawings, a first small step, and watch it fill up.</p>
              <button onClick={() => setEditing('new')} className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft"><Plus size={18} aria-hidden /> Pin your first dream</button>
            </div>
          </div>
        ) : desktop ? (
          <Board list={list} onEdit={setEditing} />
        ) : (
          <ol className="grid grid-cols-2 gap-x-4 gap-y-6 pt-2">
            {list.map((v, i) => (
              <li key={v.id}>
                <Polaroid item={v} width="100%" tilt={false} style={{ fontSize: 11 }}>
                  <Tools v={v} first={i === 0} last={i === list.length - 1} onEdit={() => setEditing(v)} />
                </Polaroid>
              </li>
            ))}
          </ol>
        )}
      </section>
      {editing && <VisionDialog item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
