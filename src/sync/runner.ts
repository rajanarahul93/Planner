// Runs sync for the signed-in account in this tab: one engine, one uploader per account across tabs (a Web
// Lock), and when to run (soon after a change, when the tab comes back or goes online, every few minutes).
// No Firebase here: the cloud code is loaded on the first cycle, after Today is up.
import { useSyncExternalStore } from 'react'
import { AccountDB, accountDbName, db, type Account } from '../db'
import { setSyncHook, useStore } from '../store'
import { replaceCloud } from './account'
import { Engine, type Report } from './engine'
import type { CloudMeta, Col, Doc, Remote, Write } from './remote'


export interface Status extends Partial<Report> { account: Account | null; running: boolean; elsewhere: boolean }
let status: Status = { account: null, running: false, elsewhere: false }
const listeners = new Set<() => void>()
const publish = (s: Partial<Status>) => { status = { ...status, ...s }; listeners.forEach((l) => l()) }
export const useSync = Object.assign(() => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => status), { peek: () => status })

/** The cloud, loaded the first time it's needed. */
const lazyRemote = (uid: string): Remote => {
  let r: Promise<Remote> | undefined
  const get = () => (r ??= import('./cloud').then((c) => c.remoteFor(uid)).catch((e) => { r = undefined; throw e }))
  return {
    meta: () => get().then((x) => x.meta()),
    setMeta: (m: CloudMeta) => get().then((x) => x.setMeta(m)),
    commit: (ws: Write[]) => get().then((x) => x.commit(ws)),
    fetch: (c: Col, after: number | null) => get().then((x) => x.fetch(c, after)),
    get: (c: Col, id: string): Promise<Doc | null> => get().then((x) => x.get(c, id)),
    clear: (c: Col) => get().then((x) => x.clear(c)),
  }
}

let engine: Engine | null = null
let stop: (() => void) | null = null
let kick: (ms?: number) => void = () => {}
let channel: BroadcastChannel | null = null

/** States where sync waits for you: it won't upload until you choose. */
const HOLD = new Set(['replaced', 'update', 'signin', 'nocloud'])
const EVERY = 5 * 60_000

/**
 * Start syncing `account` in this tab. The app must be using that account's database (or be about to:
 * call it from switchDb's prepare step). Resolves once changes are being recorded; uploading starts when
 * this tab gets the account's lock.
 */
export async function start(account: Account) {
  await stopSync()
  const adb = db instanceof AccountDB && db.name === accountDbName(account.uid) ? db : new AccountDB(accountDbName(account.uid))
  const e = (engine = new Engine(adb, lazyRemote(account.uid), { onChange: (keys, s) => useStore.getState().refresh(keys, s) }))
  await e.open()
  const h = e.hook()
  setSyncHook({ ...h, record: async (p, before) => { await h.record(p, before); queueMicrotask(() => kick(3000)) }, settings: async (n, b) => { await h.settings(n, b); queueMicrotask(() => kick(3000)) } })
  publish({ account, running: false, elsewhere: false, ...(await e.report('idle')), state: undefined, at: undefined })

  let alive = true, timer: ReturnType<typeof setTimeout> | undefined, busy = false, again = false, holder = false, backoff = 30_000
  const run = async () => {
    if (!alive || !holder) return
    if (busy) { again = true; return }
    busy = true; publish({ running: true })
    // a replace asked for while offline (an import, or "upload this device's data") goes first, before any upload
    if ((await e.db.syncstate.get('replace'))?.value) {
      try { await replaceCloud(e); await e.db.syncstate.delete('replace') } catch (err) { console.warn(err) }
    }
    const r = await e.cycle()
    busy = false
    publish({ ...r, running: false, ...(r.state === 'idle' ? {} : { at: status.at }) })
    channel?.postMessage({ uid: account.uid, report: r })
    if (!alive || HOLD.has(r.state)) return
    if (again) { again = false; return kick(0) }
    if (r.state === 'offline' || r.state === 'error') { kick(backoff); backoff = Math.min(backoff * 2, 10 * 60_000) }
    else { backoff = 30_000; kick(EVERY) }
  }
  kick = (ms = 0) => { clearTimeout(timer); timer = setTimeout(run, ms) }
  const wake = () => { if (document.visibilityState === 'visible' && !HOLD.has(status.state ?? '')) kick(500) }
  addEventListener('online', wake); document.addEventListener('visibilitychange', wake)

  // another tab of this account saved something, or synced: run soon, or show its status
  channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hearthbloom-sync')
  const store = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hearthbloom')
  if (channel) channel.onmessage = (m: MessageEvent) => { if (m.data?.uid === account.uid && !holder) publish({ ...m.data.report, elsewhere: true }) }
  if (store) store.onmessage = (m: MessageEvent) => { if (m.data?.db === adb.name && holder) kick(3000) }

  // one tab per account uploads; when it closes, the next takes over
  const released = new Promise<void>((done) => {
    stop = () => { alive = false; clearTimeout(timer); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); channel?.close(); store?.close(); done() }
  })
  if (navigator.locks) {
    navigator.locks.request(`hearthbloom-sync-${account.uid}`, { ifAvailable: false }, async () => { holder = true; publish({ elsewhere: false }); kick(0); await released }).catch(() => {})
    if (!holder) publish({ elsewhere: true })
  } else { holder = true; kick(0) } // shortcut: without Web Locks (old browsers) every tab uploads; uploads are idempotent, so only reads double
}

export async function stopSync() {
  stop?.(); stop = null; kick = () => {}
  setSyncHook(null)
  engine = null
  publish({ account: null, running: false, elsewhere: false, state: undefined, aside: [], waiting: 0, dropped: 0, error: undefined })
}

/** For the Settings screen: run now, try a set-aside row again, and the running engine. */
export const syncNow = () => kick(0)
export const retry = async (k: string) => { await engine?.retry(k); kick(0) }
export const clearDropped = async () => { if (!engine) return; engine.dropped = 0; await engine.db.syncstate.put({ key: 'dropped', value: 0 }); publish({ dropped: 0 }) }
export const currentEngine = () => engine
/** Replace the cloud with this device's data as soon as it can (now, if online). */
export const replaceSoon = async () => { if (!engine) return; await engine.db.syncstate.put({ key: 'replace', value: true }); resume() }
/** After you chose what to do about a held state: carry on. */
export const resume = () => { publish({ state: undefined }); kick(0) }
