import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, HardDrive, ShieldCheck, Upload } from 'lucide-react'
import { field, Modal } from '../cards/HabitDialog'
import { AccountDB, db } from '../db'
import { BACKUP_MAX_BYTES, backupName, makeBackup, parseBackup, type Parsed } from '../lib/backup'
import { useNow } from '../lib/hooks'
import { useStore, type Settings } from '../store'

// sync builds only: in the live build this is null and the account code isn't bundled
const AccountSection = import.meta.env.VITE_SYNC ? lazy(() => import('./Account')) : null

const TIMES: { v: Settings['time']; label: string }[] = [
  { v: 'auto', label: 'Follow the clock' }, { v: 'dawn', label: 'Dawn' }, { v: 'day', label: 'Day' }, { v: 'dusk', label: 'Dusk' }, { v: 'night', label: 'Night' },
]
const ago = (t: number, now: number) => {
  const days = Math.floor((now - t) / 86_400_000)
  const when = new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  return days < 1 ? `today (${when})` : days === 1 ? `yesterday (${when})` : `${days} days ago (${when})`
}
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-[28px] bg-card p-5 shadow-soft md:p-7">
      <h2 id={id} className="font-serif text-2xl">{title}</h2>
      <div className="mt-3 space-y-5">{children}</div>
    </section>
  )
}

function Choice<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.v} className={`flex min-h-11 cursor-pointer items-center rounded-full border px-4 font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${value === o.v ? 'border-transparent bg-ink text-paper' : 'border-line text-ink-soft hover:bg-paper-2'}`}>
            <input type="radio" name={name} className="sr-only" checked={value === o.v} onChange={() => onChange(o.v)} />{o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Is this site's storage protected from the browser clearing it, and roughly how much it uses. */
function useStorage() {
  const [state, set] = useState<{ persisted: boolean | null; usage?: number }>({ persisted: null })
  const refresh = async () => {
    const s = navigator.storage
    set({ persisted: s?.persisted ? await s.persisted() : null, usage: s?.estimate ? (await s.estimate()).usage : undefined })
  }
  useEffect(() => { refresh() }, [])
  const ask = async () => { const ok = (await navigator.storage?.persist?.()) ?? false; await refresh(); return ok }
  return { ...state, ask }
}

export default function SettingsPage() {
  const settings = useStore((s) => s.settings)
  const { setSettings, restoreBackup } = useStore()
  const now = useNow(60_000)
  const [name, setName] = useState(settings.name)
  useEffect(() => setName(settings.name), [settings.name])
  const storage = useStorage()
  const [askNote, setAskNote] = useState('')
  const [busy, setBusy] = useState<'export' | 'read' | null>(null)
  const [problem, setProblem] = useState('')
  const [pending, setPending] = useState<Extract<Parsed, { ok: true }> | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const saveName = () => { const n = name.trim().slice(0, 40); if (n !== settings.name) setSettings({ name: n, asked: true }) }

  const signedIn = db instanceof AccountDB
  const backedUp = !!settings.lastBackup && now - settings.lastBackup < 30 * 60_000
  const exportAll = async () => {
    setBusy('export'); setProblem('')
    try {
      const blob = new Blob([JSON.stringify(await makeBackup(db))], { type: 'application/json' })
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: backupName() })
      document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
      setSettings({ lastBackup: Date.now() })
      if (storage.persisted === false) storage.ask()
    } catch (e) {
      console.error(e)
      setProblem("Couldn't make the backup file. If the device is low on space, free some up and try again.")
    } finally { setBusy(null) }
  }

  const readFile = async (f: File | undefined) => {
    if (file.current) file.current.value = ''
    if (!f) return
    setProblem('')
    if (f.size > BACKUP_MAX_BYTES) return setProblem(`That file is ${mb(f.size)}, bigger than any Hearthbloom backup should be. Choose the backup file you exported.`)
    setBusy('read')
    try {
      const parsed = parseBackup(await f.text())
      if (parsed.ok) setPending(parsed)
      else setProblem(parsed.error)
    } catch { setProblem("Couldn't open that file. Try choosing it again.") } finally { setBusy(null) }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 md:space-y-6">
      <header className="px-1">
        <h1 className="font-display text-4xl md:text-5xl">Settings</h1>
        <p className="text-ink-soft">{signedIn ? 'Your name and the time of day sync to your other devices; the rest stays on this one.' : 'Everything here stays on this device.'}</p>
      </header>

      <Section id="you-h" title="You">
        <form onSubmit={(e) => { e.preventDefault(); saveName() }}>
          <label htmlFor="settings-name" className="block font-semibold">Your name</label>
          <p className="text-sm text-ink-soft">For the greeting on Today. Leave it empty for a plain "Good morning".</p>
          <div className="mt-2 flex gap-2">
            <input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} maxLength={40} autoComplete="given-name" placeholder="Your name" className={`${field} min-w-0 flex-1`} />
            <button disabled={name.trim() === settings.name} className="h-12 shrink-0 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft disabled:opacity-40">Save</button>
          </div>
        </form>
      </Section>

      <Section id="look-h" title="Look and feel">
        <Choice name="time" legend="Time of day in the meadow" value={settings.time} options={TIMES} onChange={(v) => setSettings({ time: v })} />
        <div>
          <Choice name="motion" legend="Motion" value={settings.motion ?? 'system'} onChange={(v) => setSettings({ motion: v })}
            options={[{ v: 'system', label: 'Follow my device' }, { v: 'reduce', label: 'Reduce motion' }]} />
          <p className="mt-2 text-sm text-ink-soft">Reduce motion stills the swaying, drifting and flying, and makes changes fade instead of move.</p>
        </div>
      </Section>

      {AccountSection && <Suspense fallback={null}><AccountSection exportAll={exportAll} backedUp={backedUp} /></Suspense>}

      <Section id="data-h" title="Your data">
        <div className="flex items-start gap-3 rounded-2xl bg-paper-2/60 p-4">
          {storage.persisted ? <ShieldCheck size={22} aria-hidden className="mt-0.5 shrink-0 text-[#4f8a43]" /> : <HardDrive size={22} aria-hidden className="mt-0.5 shrink-0 text-ink-soft" />}
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{storage.persisted ? 'Kept safe on this device' : storage.persisted === false ? 'Not protected yet' : 'Saved on this device'}</p>
            <p className="text-sm text-ink-soft">
              {storage.persisted ? "The browser won't clear it to free up space."
                : storage.persisted === false ? 'If this device runs low on space, the browser may clear it. Backups keep you safe either way.'
                : "This browser doesn't say whether it may clear site data."}
              {storage.usage != null && ` Using about ${mb(storage.usage)}.`}
            </p>
            {storage.persisted === false && (
              <button onClick={async () => setAskNote(await storage.ask() ? '' : "The browser said not yet. Browsers decide this themselves, often after you've used a site for a while or installed it.")}
                className="mt-2 h-11 rounded-full border border-line px-4 font-semibold hover:bg-paper-2">Ask the browser to keep it</button>
            )}
            {askNote && <p className="mt-2 text-sm text-ink-soft" role="status">{askNote}</p>}
          </div>
        </div>

        <div>
          <p className="font-semibold">Backup</p>
          <p className="text-sm text-ink-soft" data-testid="last-backup">{settings.lastBackup ? `Last backed up ${ago(settings.lastBackup, now)}.` : 'Not backed up yet.'} The file holds everything, photos included. Keep it somewhere safe.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={exportAll} disabled={busy !== null} className="flex h-12 items-center gap-2 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft disabled:opacity-60">
              <Download size={18} aria-hidden /> {busy === 'export' ? 'Making the file…' : 'Export my data'}
            </button>
            <label className={`flex h-12 cursor-pointer items-center gap-2 rounded-full border border-line px-5 font-semibold hover:bg-paper-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              <Upload size={18} aria-hidden /> {busy === 'read' ? 'Checking the file…' : 'Import a backup'}
              <input ref={file} id="import-file" type="file" accept=".json,application/json" className="sr-only" onChange={(e) => readFile(e.target.files?.[0])} />
            </label>
          </div>
          {problem && <p role="alert" ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })} className="mt-3 scroll-mb-28 rounded-2xl bg-[#fbe3dc] p-3 text-sm text-[#7a2e19]">{problem}</p>}
        </div>
      </Section>

      {pending && (
        <Modal title="Replace your data?" onClose={() => setPending(null)}>
          <p>This backup was made{Number.isNaN(pending.exported.getTime()) ? '' : ` on ${pending.exported.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}`}{pending.backup.settings.name ? ` for ${pending.backup.settings.name}` : ''}. It has:</p>
          {pending.counts.length
            ? <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm" aria-label="What's in the backup">{pending.counts.map((c) => <li key={c.table}><b className="num">{c.n}</b> {c.label}</li>)}</ul>
            : <p className="mt-2 text-sm text-ink-soft">Nothing yet: it's from a fresh start.</p>}
          <p className="mt-4 rounded-2xl bg-[#fdf0da] p-3 text-sm">Everything on this device now is replaced by the backup{signedIn ? ', and so is your account on all your devices' : ''}. You can undo it straight after, or export first to keep a copy of what's here.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button onClick={() => setPending(null)} className="h-12 rounded-full px-4 font-semibold text-ink-soft hover:bg-paper-2">Cancel</button>
            <button onClick={async () => {
              const b = pending.backup; setPending(null)
              const saved = await restoreBackup(b)
              // signed in: the import replaces the account too, so other devices stop and ask instead of mixing it with old data
              if (import.meta.env.VITE_SYNC && saved && db instanceof AccountDB) (await import('../sync/runner')).replaceSoon()
            }} className="h-12 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft">Replace my data</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
