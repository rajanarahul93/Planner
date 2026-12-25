// Settings → Sync: sign in, the first-sign-in choice, status, sign out, delete cloud data. Sync builds only;
// the cloud code loads when the sign-in window opens.
import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, CloudOff, Download, LogOut, RefreshCw, Trash2 } from 'lucide-react'
import { Modal } from '../cards/HabitDialog'
import { AccountDB, accountDbName, db, HearthDB, saveAccount, type Account } from '../db'
import { useStore } from '../store'
import { useNow } from '../lib/hooks'
import { choose, copyToDevice, deleteCloud, firstLook, useCloud, type FirstChoice } from '../sync/account'
import { Engine } from '../sync/engine'
import { clearDropped, currentEngine, replaceSoon, resume, retry, start, stopSync, syncNow, useSync } from '../sync/runner'

type Cloud = typeof import('../sync/cloud')
let cloudLoad: Promise<Cloud> | undefined
const loadCloud = () => (cloudLoad ??= import('../sync/cloud').catch((e) => { cloudLoad = undefined; throw e }))
/** The cloud code, once loaded (so the sign-in click can open Google's window straight away). */
function useCloudCode(want: boolean) {
  const [c, set] = useState<Cloud | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { if (want) loadCloud().then(set, () => setFailed(true)) }, [want])
  return { cloud: c, failed }
}

const btn = 'flex h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold disabled:opacity-50'
const primary = `${btn} bg-accent text-accent-ink shadow-soft`
const quiet = `${btn} border border-line hover:bg-paper-2`
const Alert = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-2xl bg-[#fbe3dc] p-3 text-sm text-[#7a2e19]">{children}</p>
const minutes = (t: number, now: number) => { const m = Math.round((now - t) / 60_000); return m < 1 ? 'just now' : m === 1 ? 'a minute ago' : m < 60 ? `${m} minutes ago` : new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) }

/** Switch the app to an account's database, recording changes from the first one. */
const useAccount = (a: Account) => useStore.getState().switchDb(new AccountDB(accountDbName(a.uid)), () => start(a))

type Counts = { table: string; n: number; label: string }[]
type Step = { at: 'backup' } | { at: 'looking' } | { at: 'choose'; engine: Engine; who: Account; device: Counts; cloud: Counts } | { at: 'update' }

function SignIn({ onClose, exportAll, backedUp }: { onClose: () => void; exportAll: () => Promise<void>; backedUp: boolean }) {
  const { cloud, failed } = useCloudCode(true)
  const [step, setStep] = useState<Step>({ at: 'backup' })
  const [problem, setProblem] = useState('')
  const [pick, setPick] = useState<FirstChoice>('merge')
  const [sure, setSure] = useState(false)

  const finish = async (engine: Engine, who: Account, choice: FirstChoice) => {
    setStep({ at: 'looking' })
    try { await choose(engine, db, choice) } catch (e) {
      console.error(e)
      engine.db.close()
      setStep({ at: 'backup' })
      return setProblem("Couldn't finish. Nothing on this device changed; try signing in again.")
    }
    engine.db.close()
    saveAccount({ ...who, ...(choice === 'cloud' ? { kept: true } : {}) })
    await useAccount(who)
    onClose()
  }
  const signIn = async () => {
    if (!cloud) return
    setProblem('')
    let who: Account
    try { who = await cloud.signIn() } catch (e) { return setProblem(cloud.signInProblem(e)) }
    await afterSignIn(who)
  }
  const afterSignIn = async (who: Account) => {
    if (!cloud) return
    setStep({ at: 'looking' })
    try {
      const adb = new AccountDB(accountDbName(who.uid))
      const engine = new Engine(adb, await cloud.remoteFor(who.uid))
      await engine.open()
      // signed in here before (and kept its copy): carry on with it
      if (engine.epoch) { adb.close(); saveAccount(who); await useAccount(who); return onClose() }
      const look = await firstLook(engine, db)
      if (look.update) return setStep({ at: 'update' })
      if (!look.ask) return finish(engine, who, look.fresh ? 'cloud' : 'merge')
      setStep({ at: 'choose', engine, who, device: look.device!, cloud: look.cloud! })
    } catch (e) {
      console.error(e)
      setStep({ at: 'backup' })
      setProblem("Couldn't reach your account. Check your connection and try again. Nothing has changed on this device.")
    }
  }
  // test builds: a made-up account, without Google's window
  useEffect(() => {
    if (!cloud?.testSignIn) return
    ;(window as unknown as { hbTestSignIn?: (s: string, e: string) => Promise<void> }).hbTestSignIn = async (sub, email) => afterSignIn(await cloud.testSignIn!(sub, email))
  }, [cloud]) // eslint-disable-line react-hooks/exhaustive-deps

  if (step.at === 'update') return (
    <Modal title="Update first" onClose={onClose}>
      <p>Your account has data from a newer version of Hearthbloom. Reload this page to update, then sign in again.</p>
      <div className="mt-4 flex justify-end"><button onClick={() => location.reload()} className={primary}>Reload</button></div>
    </Modal>
  )
  if (step.at === 'choose') {
    const opts: { v: FirstChoice; title: string; text: string }[] = [
      { v: 'merge', title: 'Put them together', text: 'Everything from both. The same habit on both becomes one and its logs add up. A journal page written on both keeps both texts.' },
      { v: 'device', title: "Keep this device's", text: 'Your account is replaced by what is on this device. Your other devices will ask before they change anything.' },
      { v: 'cloud', title: "Keep the account's", text: 'Use your account as it is. What is on this device now stays here, for when you sign out.' },
    ]
    const List = ({ title, rows }: { title: string; rows: Counts }) => (
      <div className="rounded-2xl bg-paper-2/60 p-3">
        <p className="font-semibold">{title}</p>
        {rows.length ? <ul className="mt-1 space-y-0.5 text-sm">{rows.map((r) => <li key={r.table}><b className="num">{r.n}</b> {r.label}</li>)}</ul> : <p className="text-sm text-ink-soft">Nothing yet</p>}
      </div>
    )
    return (
      <Modal title="Your account has a planner too" onClose={() => { step.engine.db.close(); onClose() }}>
        <p className="text-ink-soft">Signed in as {step.who.email}. What should happen to the two?</p>
        <div className="mt-3 grid grid-cols-2 gap-2"><List title="On this device" rows={step.device} /><List title="In your account" rows={step.cloud} /></div>
        <fieldset className="mt-4 space-y-2">
          <legend className="sr-only">Choose</legend>
          {opts.map((o) => (
            <label key={o.v} className={`block cursor-pointer rounded-2xl border p-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus ${pick === o.v ? 'border-ink bg-paper-2/60' : 'border-line'}`}>
              <input type="radio" name="first" className="sr-only" checked={pick === o.v} onChange={() => { setPick(o.v); setSure(false) }} />
              <span className="font-semibold">{o.title}{o.v === 'merge' && <span className="ml-2 text-sm font-normal text-ink-soft">recommended</span>}</span>
              <span className="block text-sm text-ink-soft">{o.text}</span>
            </label>
          ))}
        </fieldset>
        {pick === 'device' && sure && <p className="mt-3 rounded-2xl bg-[#fdf0da] p-3 text-sm">Everything in your account is replaced. Press again to go ahead.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => { step.engine.db.close(); onClose() }} className={`${btn} text-ink-soft hover:bg-paper-2`}>Cancel</button>
          <button onClick={() => (pick === 'device' && !sure ? setSure(true) : finish(step.engine, step.who, pick))} className={primary}>
            {pick === 'device' && sure ? "Replace my account's data" : 'Continue'}
          </button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title="Sync your devices" onClose={onClose}>
      <p className="text-ink-soft">Sign in with Google to keep this planner in step on your phone and computer. It stays on this device too, and works offline.</p>
      <ol className="mt-4 space-y-4">
        <li>
          <p className="font-semibold">1. Save a backup first</p>
          <p className="text-sm text-ink-soft">A file with everything on this device, in case you want it back.</p>
          <button onClick={exportAll} className={`${quiet} mt-2`}>{backedUp ? <CheckCircle2 size={18} aria-hidden className="text-[#4f8a43]" /> : <Download size={18} aria-hidden />} {backedUp ? 'Saved. Save again' : 'Export my data'}</button>
        </li>
        <li>
          <p className="font-semibold">2. Sign in</p>
          <p className="text-sm text-ink-soft">A Google window opens. Nothing is uploaded until you've chosen what happens next.</p>
          <button onClick={signIn} disabled={!cloud || step.at === 'looking'} className={`${primary} mt-2`}>
            {step.at === 'looking' ? 'Looking at your account…' : cloud ? 'Sign in with Google' : failed ? "Couldn't load sign-in" : 'Getting ready…'}
          </button>
        </li>
      </ol>
      {failed && <div className="mt-3"><Alert>Couldn't load sign-in. Check your connection, then close this and try again.</Alert></div>}
      {problem && <div className="mt-3"><Alert>{problem}</Alert></div>}
    </Modal>
  )
}

function SignOut({ onClose, waiting, kept, exportAll }: { onClose: () => void; waiting: number; kept: boolean; exportAll: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const go = async (keep: boolean) => {
    setBusy(true)
    const acc = db as AccountDB
    await stopSync()
    const device = new HearthDB()
    if (keep) await copyToDevice(acc, device)
    saveAccount(null)
    await useStore.getState().switchDb(device)
    await acc.delete()
    await (await loadCloud()).signOut().catch(console.error)
    onClose()
  }
  return (
    <Modal title="Sign out of sync?" onClose={onClose}>
      {waiting > 0 && <p className="mb-3 rounded-2xl bg-[#fdf0da] p-3 text-sm">{waiting === 1 ? '1 change hasn’t' : `${waiting} changes haven’t`} reached your account yet. Sync first, or {waiting === 1 ? 'it' : 'they'} will only be in the copy on this device.</p>}
      <div className="space-y-2">
        <button disabled={busy} onClick={() => go(true)} className="block w-full rounded-2xl border border-line p-3 text-left hover:bg-paper-2 disabled:opacity-50">
          <span className="font-semibold">Keep a copy here</span>
          <span className="block text-sm text-ink-soft">Your planner stays on this device as it is now, and stops syncing.{kept && " It takes the place of what this device had before you signed in."}</span>
        </button>
        <button disabled={busy} onClick={() => (waiting > 0 && !sure ? setSure(true) : go(false))} className="block w-full rounded-2xl border border-line p-3 text-left hover:bg-paper-2 disabled:opacity-50">
          <span className="font-semibold">{sure ? 'Remove anyway' : 'Remove it from this device'}</span>
          <span className="block text-sm text-ink-soft">{sure ? 'The changes that haven’t uploaded will be lost.' : 'This device goes back to what it had before you signed in. Your planner stays in your account.'}</span>
        </button>
      </div>
      {kept && <button onClick={exportAll} className={`${quiet} mt-3`}><Download size={18} aria-hidden /> Export my data first</button>}
      <div className="mt-4 flex justify-end"><button onClick={onClose} className={`${btn} text-ink-soft hover:bg-paper-2`}>Cancel</button></div>
    </Modal>
  )
}

function DeleteCloud({ onClose, exportAll, backedUp }: { onClose: () => void; exportAll: () => Promise<void>; backedUp: boolean }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const go = async () => {
    const e = currentEngine()
    if (!e) return
    setBusy(true); setProblem('')
    try { await deleteCloud(e) } catch { setBusy(false); return setProblem("Couldn't reach your account, so nothing was deleted. Check your connection and try again.") }
    const acc = db as AccountDB
    await stopSync()
    const device = new HearthDB()
    await copyToDevice(acc, device)
    saveAccount(null)
    await useStore.getState().switchDb(device)
    await acc.delete()
    await (await loadCloud()).signOut().catch(console.error)
    onClose()
  }
  return (
    <Modal title="Delete your cloud data?" onClose={onClose}>
      <p>Everything in your account is deleted from the cloud, and this device signs out. Your planner stays on this device. Your other devices will stop syncing and ask what to do.</p>
      <button onClick={exportAll} className={`${quiet} mt-3`}>{backedUp ? <CheckCircle2 size={18} aria-hidden className="text-[#4f8a43]" /> : <Download size={18} aria-hidden />} {backedUp ? 'Saved' : 'Export my data first'}</button>
      {problem && <div className="mt-3"><Alert>{problem}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={onClose} className={`${btn} text-ink-soft hover:bg-paper-2`}>Cancel</button>
        <button onClick={go} disabled={busy} className={`${btn} bg-[#b4442a] text-white`}>{busy ? 'Deleting…' : 'Delete my cloud data'}</button>
      </div>
    </Modal>
  )
}

/** What to do after another device replaced (or deleted) the account's data. Nothing is uploaded until you choose. */
function Replaced({ exportAll }: { exportAll: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const useTheirs = async () => {
    const e = currentEngine(); if (!e) return
    setBusy(true)
    const a = useSync.peek().account
    try { await useCloud(e); if (a) await useAccount(a) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-3 rounded-2xl bg-[#fdf0da] p-4">
      <p className="font-semibold">Your account was replaced from another device</p>
      <p className="text-sm">Its data was replaced or deleted somewhere else. Nothing from this device has been uploaded since. Choose what to keep:</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={exportAll} className={quiet}><Download size={18} aria-hidden /> Export my data</button>
        <button onClick={useTheirs} disabled={busy} className={primary}>Use my account's data</button>
        <button onClick={() => (sure ? replaceSoon() : setSure(true))} disabled={busy} className={quiet}>{sure ? "Yes, replace my account's data" : "Upload this device's data instead"}</button>
      </div>
      {sure && <p className="text-sm">This replaces what is in your account with what is on this device.</p>}
    </div>
  )
}

export default function AccountSection({ exportAll, backedUp }: { exportAll: () => Promise<void>; backedUp: boolean }) {
  const s = useSync()
  const now = useNow(30_000)
  const [open, setOpen] = useState<'signin' | 'signout' | 'delete' | null>(null)
  const signedIn = !!s.account
  const { cloud } = useCloudCode(s.state === 'signin')
  const again = async () => {
    if (!cloud || !s.account) return
    try { const who = await cloud.signIn(); if (who.uid === s.account.uid) resume() } catch (e) { console.error(e) }
  }

  const line = s.state === 'offline' ? "You're offline. Changes are kept here and upload when you're back."
    : s.state === 'error' ? s.error
    : s.running ? 'Syncing…'
    : s.at ? `Up to date, ${minutes(s.at, now)}` : 'Ready to sync'
  return (
    <section aria-labelledby="sync-h" className="rounded-[28px] bg-card p-5 shadow-soft md:p-7">
      <h2 id="sync-h" className="font-serif text-2xl">Sync</h2>
      <div className="mt-3 space-y-4">
        {!signedIn ? (
          <>
            <p className="text-ink-soft">Keep this planner in step on your phone and computer. Sign in with Google; your data stays on this device too.</p>
            <button onClick={() => setOpen('signin')} className={primary}>Sign in to sync</button>
          </>
        ) : (
          <>
            <p>Signed in as <b>{s.account!.email}</b></p>
            {s.state === 'replaced' || s.state === 'nocloud' ? <Replaced exportAll={exportAll} />
              : s.state === 'update' ? <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#fdf0da] p-4"><p className="flex-1 text-sm">Another device uses a newer version of Hearthbloom with this account. Reload to update; nothing uploads until then.</p><button onClick={() => location.reload()} className={primary}>Reload</button></div>
              : s.state === 'signin' ? <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#fdf0da] p-4"><p className="flex-1 text-sm">Sign in again to carry on syncing. Your changes are kept here meanwhile.</p><button onClick={again} disabled={!cloud} className={primary}>Sign in with Google</button></div>
              : (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="status" className="flex flex-1 items-center gap-2 text-sm text-ink-soft" data-testid="sync-status">
                    {s.state === 'offline' || s.state === 'error' ? <CloudOff size={18} aria-hidden className="shrink-0" /> : <CheckCircle2 size={18} aria-hidden className="shrink-0 text-[#4f8a43]" />}
                    <span>{line}{s.elsewhere && ' (in another tab)'}{!!s.waiting && !s.running && ` · ${s.waiting === 1 ? '1 change' : `${s.waiting} changes`} waiting`}</span>
                  </p>
                  <button onClick={syncNow} disabled={s.running || s.elsewhere} className={quiet}><RefreshCw size={18} aria-hidden className={s.running ? 'animate-spin' : ''} /> Sync now</button>
                </div>
              )}
            {!!s.aside?.length && (
              <div className="space-y-2">
                <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} aria-hidden className="text-[#b4442a]" /> {s.aside.length === 1 ? "1 thing couldn't upload" : `${s.aside.length} things couldn't upload`}</p>
                <p className="text-sm text-ink-soft">They're kept on this device. Everything else carries on syncing.</p>
                <ul className="space-y-1.5">{s.aside.map((a) => (
                  <li key={a.k} className="flex flex-wrap items-center gap-2 rounded-2xl bg-paper-2/60 p-3 text-sm">
                    <span className="min-w-0 flex-1"><b>{a.what[0].toUpperCase() + a.what.slice(1)}</b>: {a.reason}.</span>
                    <button onClick={() => retry(a.k)} className="h-9 rounded-full border border-line px-3 font-semibold hover:bg-paper-2">Try again</button>
                  </li>
                ))}</ul>
              </div>
            )}
            {!!s.dropped && (
              <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-paper-2/60 p-3 text-sm">
                <span className="flex-1">{s.dropped === 1 ? '1 edit was' : `${s.dropped} edits were`} not kept: {s.dropped === 1 ? 'it was' : 'they were'} made on something deleted on another device.</span>
                <button onClick={clearDropped} className="h-9 rounded-full border border-line px-3 font-semibold hover:bg-paper-2">OK</button>
              </p>
            )}
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <button onClick={() => setOpen('signout')} className={quiet}><LogOut size={18} aria-hidden /> Sign out</button>
              <button onClick={() => setOpen('delete')} className={`${btn} text-[#b4442a] hover:bg-paper-2`}><Trash2 size={18} aria-hidden /> Delete my cloud data</button>
            </div>
          </>
        )}
      </div>
      {open === 'signin' && <SignIn onClose={() => setOpen(null)} exportAll={exportAll} backedUp={backedUp} />}
      {open === 'signout' && <SignOut onClose={() => setOpen(null)} waiting={s.waiting ?? 0} kept={!!s.account?.kept} exportAll={exportAll} />}
      {open === 'delete' && <DeleteCloud onClose={() => setOpen(null)} exportAll={exportAll} backedUp={backedUp} />}
    </section>
  )
}
