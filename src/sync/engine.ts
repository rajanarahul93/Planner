// Sync for one signed-in account. The device's database is the one the app uses; this keeps a copy in the
// cloud in step with it.
//
// - Every change is queued (outbox) in the same database step that saves it, so a change is never saved
//   without its upload. The queue holds which fields changed and when; uploads send the row's current
//   values (absolute, never "add 1"), so sending twice changes nothing. An entry leaves the queue only
//   when the cloud confirmed exactly what it holds.
// - Each cycle fetches first (everything written since the last fetch, by the server's clock, with a
//   minute of overlap), merges, then uploads.
// - Fields merge one by one: the later edit wins, by edit time on the server's clock (each device measures
//   its own clock against the server's). Counts add up: each device writes only its own share, and timer
//   sessions are written once per session. A journal page changed on two devices keeps both texts.
//   Deletes win over edits; only an undo brings a row back (a higher generation).
// - A refused batch is split until the refused row is found; that row is set aside (kept on the device,
//   named in plain words) and the rest carries on. Rows changed together stay together.
import type { AccountDB, OutRow, SyncMeta } from '../db'
import type { Patch, SyncHook } from '../store'
import { LIMITS } from './limits'
import { shrinkPhoto } from './photo'
import { changed, describe, flat, fromCloud, isSyncTable, same, SYNC_TABLES, toCloud, unflat, type Fields, type Row, type SyncTable } from './model'
import { REMOVE, RemoteError, SERVER_TIME, type CloudMeta, type Doc, type Remote, type Write } from './remote'

/** The data format this version writes. A newer one in the cloud means this version must not upload. */
export const FORMAT = 1
export const JOURNAL_JOIN = '\n\n— From your other device —\n'
const MAX_WRITES = 500
const MAX_BYTES = 8 * 1024 * 1024 // under Firestore's 10 MiB per request
const CHUNK = 200

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'replaced' | 'update' | 'nocloud' | 'signin'
export interface Aside { k: string; what: string; reason: string }
export interface Report { state: SyncState; waiting: number; aside: Aside[]; dropped: number; at?: number; error?: string }

const META_TABLES = ['outbox', 'syncmeta', 'syncstate'] as const
const split = (id: string) => { const i = id.indexOf('~'); return [id.slice(0, i) as SyncTable, id.slice(i + 1)] as const }
const isCounted = (m?: SyncMeta) => !!(m?.n || m?.s)
const sum = (o?: Record<string, number>) => Object.values(o ?? {}).reduce((a, b) => a + b, 0)

/** Plain words for why the cloud refused a row. */
const refusal = (t: SyncTable, row: Row | null) => {
  const lim = (LIMITS as unknown as Record<string, Record<string, number>>)[t] ?? {}
  for (const [f, max] of Object.entries(lim)) {
    const v = row?.[f]
    if (typeof v === 'string' && v.length > max) return `it is longer than the cloud allows (${max.toLocaleString('en')} characters)`
    if (Array.isArray(v) && v.length > max) return `it has more than ${max} ${f}`
  }
  return 'the cloud refused it'
}

export interface EngineOpts {
  /** this device's clock, in ms (tests give each device its own, skewed) */
  now?: () => number
  /** how far back each fetch reaches before the last position, in ms */
  overlap?: number
  /** the smaller copy of a photo that goes to the cloud (the browser's canvas by default) */
  shrink?: (blob: Blob, w: number, h: number) => Promise<Small>
  /** rows (and shared settings) that sync wrote, for the app to re-read */
  onChange?: (keys: Partial<Record<string, string[]>>, settings: boolean) => void | Promise<void>
}

export interface Small { data: Uint8Array; w: number; h: number; type: string }
const isPhoto = (k: string) => k.startsWith('photos~')

export class Engine {
  device = ''
  epoch = 0
  pos: number | null = null
  offset = 0
  dropped = 0
  private grp = 0
  /** measured this device's clock against the server's in this session */
  private measured = false
  /** this device has never measured its clock: edits so far are on its own clock */
  private never = true
  private sent: { ids: Set<string>; mid: number } | null = null
  private now: () => number
  private overlap: number

  constructor(public db: AccountDB, public remote: Remote, private opts: EngineOpts = {}) {
    this.now = opts.now ?? Date.now
    this.overlap = opts.overlap ?? 60_000
  }

  /** Load this device's id (made once per account database: never in a backup, new after a reinstall), epoch and position. */
  async open() {
    const st = Object.fromEntries((await this.db.syncstate.toArray()).map((r) => [r.key, r.value]))
    this.device = (st.device as string) ?? crypto.randomUUID().replaceAll('-', '').slice(0, 16)
    if (!st.device) await this.db.syncstate.put({ key: 'device', value: this.device })
    this.epoch = (st.epoch as number) ?? 0
    this.pos = (st.pos as number | null) ?? null
    this.ppos = (st.ppos as number | null) ?? null
    this.offset = (st.offset as number) ?? 0
    this.never = st.offset == null
    this.dropped = (st.dropped as number) ?? 0
    return this
  }
  private save(key: string, value: unknown) { return this.db.syncstate.put({ key, value }) }
  async setEpoch(e: number) { this.epoch = e; await this.save('epoch', e) }

  private last = 0
  /** Now, on the server's clock as best this device knows it; never the same twice, so every edit is told apart. */
  clock() { return (this.last = Math.max(this.last + 1, Math.round(this.now() + this.offset))) }

  // ---------- recording local changes (runs inside the app's own database step) ----------

  hook(): SyncHook {
    return {
      tables: [...META_TABLES],
      record: (p, before) => this.record(p, before),
      settings: async (now, before) => {
        await this.mark('settings', 'settings', { key: 'settings', value: before }, { key: 'settings', value: now }, this.clock(), ++this.grp, undefined, false)
      },
    }
  }

  async record(p: Patch, before: Patch) {
    const time = this.clock()
    const grp = Date.now() * 1000 + (++this.grp % 1000)
    // a timer that stopped (or an undo that restarted it) books its time to that session, not to this device's share
    const session = new Map<string, number>()
    for (const [h, v] of Object.entries(p.timers ?? {})) {
      const was = before.timers?.[h]
      if (v == null && was != null) session.set(h, was)
      else if (v != null && was == null) session.set(h, v)
    }
    for (const [k, v] of Object.entries(p.photos ?? {})) {
      if (v == null && before.photos?.[k] == null) continue
      // a photo never changes in place (a new one gets a new id): queue it whole, or its delete
      const id = `photos~${k}`
      const o: OutRow = (await this.db.outbox.get(id)) ?? { k: id, f: {}, v: 0, grp }
      if (v == null) { o.del = true; o.f = {} } else { delete o.del; o.f = { data: time } }
      o.v++; o.grp = grp; delete o.aside
      await this.db.outbox.put(o)
    }
    for (const [t, rows] of Object.entries(p) as [string, Record<string, unknown>][]) {
      if (!isSyncTable(t) || !rows) continue
      for (const [k, v] of Object.entries(rows)) {
        if (v == null && (before as Record<string, Record<string, unknown> | undefined>)[t]?.[k] == null) continue
        const asRow = (x: unknown) => (x == null ? null : t === 'timers' ? { habitId: k, startedAt: x } : (x as Row))
        const a = asRow(v), b = asRow((before as Record<string, Record<string, unknown> | undefined>)[t]?.[k])
        let counted = false
        if (t === 'entries') {
          const hid = ((a ?? b) as Row).habitId as string
          const h = (p.habits?.[hid] ?? (await this.db.habits.get(hid))) as { type?: string } | null | undefined
          counted = !!h && h.type !== 'check'
        }
        await this.mark(t, k, b, a, time, grp, t === 'entries' ? session.get(((a ?? b) as Row).habitId as string) : undefined, counted)
      }
    }
  }

  private async mark(t: SyncTable, k: string, before: Row | null, after: Row | null, time: number, grp: number, session: number | undefined, counted: boolean) {
    const id = `${t}~${k}`
    const m: SyncMeta = (await this.db.syncmeta.get(id)) ?? { k: id, g: 0, u: {} }
    const o: OutRow = (await this.db.outbox.get(id)) ?? { k: id, f: {}, v: 0, grp }
    if (counted || isCounted(m)) {
      // the total shown is never below zero; if the shares add up to less (two devices lowered it at once),
      // a change counts from the real total, so the next +1 shows as 1
      const real = sum(m.n) + sum(m.s)
      const was = Number(before?.value ?? 0)
      const delta = Number(after?.value ?? 0) - (was === 0 && real < 0 ? real : was)
      m.n ??= {}
      m.s ??= {}
      if (session != null) { m.s[session] = (m.s[session] ?? 0) + delta; o.f[`s.${session}`] = time }
      else { m.n[this.device] = (m.n[this.device] ?? 0) + delta; o.f[`n.${this.device}`] = time }
      if (!m.c || m.x) { o.f.habitId = time; o.f.day = time }
      delete o.del
      await this.db.syncmeta.put(m)
    } else if (after == null) {
      o.del = true
      o.f = {}
    } else {
      const parts = before == null || o.del ? Object.keys(flat(t, toCloud(t, after))) : changed(t, before, after)
      if (!parts.length && !o.del) return
      for (const p of parts) o.f[p] = time
      delete o.del
    }
    o.v++
    o.grp = grp
    delete o.aside
    await this.db.outbox.put(o)
  }

  // ---------- local rows ----------

  private async local(t: SyncTable, k: string): Promise<Row | null> {
    return ((await this.db.table(t === 'settings' ? 'settings' : t).get(k)) as Row | undefined) ?? null
  }
  private async putLocal(t: SyncTable, k: string, row: Row | null) {
    const tab = this.db.table(t)
    if (row) await tab.put(row)
    else if (t !== 'settings') await tab.delete(k)
  }
  private tx<T>(fn: () => Promise<T>) {
    return this.db.transaction('rw', [...Object.keys(SYNC_TABLES), 'photos', ...META_TABLES].map((n) => this.db.table(n)), fn)
  }

  // ---------- fetching and merging ----------

  /** Fetch what changed in the cloud since last time and merge it in. */
  async pull() {
    const docs = await this.remote.fetch('rows', this.pos == null ? null : this.pos - this.overlap)
    const keys: Record<string, Set<string>> = {}
    let settings = false
    let pos = this.pos
    for (let i = 0; i < docs.length; i += CHUNK) {
      await this.tx(async () => {
        for (const d of docs.slice(i, i + CHUNK)) {
          pos = Math.max(pos ?? 0, d.at)
          this.measure(d)
          if (d.e !== this.epoch || !d.t || !isSyncTable(d.t)) continue
          if (await this.merge(d)) {
            if (d.t === 'settings') settings = true
            else (keys[d.t] ??= new Set()).add(d.k)
          }
        }
      })
    }
    this.pos = pos
    await this.save('pos', pos)
    await this.save('offset', this.offset)
    await this.save('dropped', this.dropped)
    const changedKeys = Object.fromEntries(Object.entries(keys).map(([t, s]) => [t, [...s]]))
    if (Object.keys(changedKeys).length || settings) await this.opts.onChange?.(changedKeys, settings)
    return docs.length
  }

  /**
   * Once per session: rewrite meta/state unchanged and read back the server's time of that write, so this
   * device's edit times are on the server's clock even before it has uploaded anything (1 write, 1 read).
   */
  private async ping(meta: CloudMeta) {
    const t0 = this.now()
    await this.remote.setMeta({ epoch: meta.epoch, v: meta.v })
    const t1 = this.now()
    const at = (await this.remote.meta())?.at
    if (at == null) return
    const shift = Math.round(at - (t0 + t1) / 2 - this.offset)
    this.offset += shift
    this.measured = true
    await this.tx(async () => {
      // edits made offline before this device ever reached the cloud were timed by its own clock: move them onto the server's
      if (this.never && shift) for (const o of await this.db.outbox.toArray()) {
        await this.db.outbox.put({ ...o, f: Object.fromEntries(Object.entries(o.f).map(([p, t]) => [p, t + shift])) })
      }
      this.never = false
      await this.save('offset', this.offset)
    })
  }

  /** Our own writes come back with the server's time: that tells how far this device's clock is off. */
  private measure(d: Doc) {
    if (!this.sent?.ids.has(d.id)) return
    this.offset = d.at - this.sent.mid
    this.sent = null
  }

  /** Merge one cloud row into this device. True if the local row changed. */
  private async merge(doc: Doc): Promise<boolean> {
    const t = doc.t as SyncTable
    const id = doc.id
    const m: SyncMeta = (await this.db.syncmeta.get(id)) ?? { k: id, g: 0, u: {} }
    const o = await this.db.outbox.get(id)
    const local = await this.local(t, doc.k)
    if (m.c && doc.g < m.g) return false
    if (doc.x) {
      if (m.x && doc.g === m.g) return false
      // deleted in the cloud: edits waiting here were to something deleted elsewhere, and are dropped
      if (o && !o.del && Object.keys(o.f).length) this.dropped++
      await this.db.outbox.delete(id)
      await this.db.syncmeta.put({ k: id, g: doc.g, x: true, c: true, u: {} })
      if (local) await this.putLocal(t, doc.k, null)
      return !!local
    }
    if (o?.aside) {
      // set aside here: keep this device's version, only learn where the cloud is
      await this.db.syncmeta.put({ ...m, g: Math.max(m.g, doc.g), x: false, c: true, u: { ...doc.u } })
      return false
    }
    const mine = o
    if (mine?.del) {
      // deleted here and not uploaded yet: the delete wins; just learn the generation
      await this.db.syncmeta.put({ ...m, g: Math.max(m.g, doc.g), x: false, c: true, u: { ...doc.u } })
      return false
    }
    const cloud = flat(t, doc.d)
    const cu = doc.u ?? {}
    const here = local ? flat(t, toCloud(t, local)) : {}
    const out: Fields = {}
    for (const p of new Set([...Object.keys(cloud), ...Object.keys(here), ...Object.keys(mine?.f ?? {})])) {
      if (p.startsWith('n.') || p.startsWith('s.')) continue
      const edited = mine?.f[p]
      if (edited != null && !((cu[p] ?? -Infinity) > edited)) { if (p in here) out[p] = here[p]; continue }
      if (edited != null) delete mine!.f[p]
      if (p in cloud) out[p] = cloud[p]
    }
    // a journal page written on two devices keeps both texts
    if (t === 'journal' && mine?.f.text != null && typeof cloud.text === 'string' && cloud.text !== m.jb && cloud.text !== here.text) {
      const a = String(here.text ?? ''), b = cloud.text
      const both = !a ? b : !b || a.includes(b) ? a : b.includes(a) ? b : `${a}${JOURNAL_JOIN}${b}`
      if (both.length > LIMITS.journal.text) { mine!.aside = `both devices changed it, and together the texts are longer than ${LIMITS.journal.text.toLocaleString('en')} characters`; out.text = a }
      else { out.text = both; mine!.f.text = Math.max(mine!.f.text, cu.text ?? 0) + 1 }
    }
    const next: SyncMeta = { k: id, g: doc.g, c: true, u: { ...cu }, ...(t === 'journal' && typeof cloud.text === 'string' ? { jb: cloud.text } : m.jb != null ? { jb: m.jb } : {}) }
    let row: Row | null
    if (t === 'entries' && (doc.n || doc.s || isCounted(m))) {
      // counts: every device's share (this device's own as it holds it) plus every timer session
      next.n = { ...doc.n, ...(m.n?.[this.device] != null ? { [this.device]: m.n[this.device] } : {}) }
      next.s = { ...doc.s }
      for (const p of Object.keys(mine?.f ?? {})) if (p.startsWith('s.')) next.s[p.slice(2)] = m.s?.[p.slice(2)] ?? 0
      const value = Math.max(0, sum(next.n) + sum(next.s))
      const [habitId, day] = doc.k.split('|')
      row = value > 0 ? { id: doc.k, habitId: out.habitId ?? habitId, day: out.day ?? day, value } : null
    } else {
      row = fromCloud(t, doc.k, unflat(t, out), local)
    }
    await this.db.syncmeta.put(next)
    if (mine) Object.keys(mine.f).length || mine.del ? await this.db.outbox.put(mine) : await this.db.outbox.delete(id)
    if (same(row, local)) return false
    await this.putLocal(t, doc.k, row)
    return true
  }

  // ---------- uploading ----------

  /** The write for one queued row, or null if there is nothing to send. */
  private async writeFor(o: OutRow): Promise<{ w: Write; sent: Sent } | null> {
    const [t, k] = split(o.k)
    const m = await this.db.syncmeta.get(o.k)
    const local = await this.local(t, k)
    if (o.del && !local) {
      if (!m?.c || m.x) return null // never reached the cloud, or already deleted there
      const g = m.g + 1
      return { w: { col: 'rows', id: o.k, merge: false, data: { t, k, e: this.epoch, g, x: true, at: SERVER_TIME, u: {}, d: {} } }, sent: { o, g, x: true, u: {} } }
    }
    const counted = t === 'entries' && isCounted(m)
    const full = !m?.c || !!m.x
    const g = m?.x ? m.g + 1 : m?.g ?? 0
    let d: Fields
    const u: Record<string, number | typeof REMOVE> = {}
    if (counted) {
      const [habitId, day] = k.split('|')
      d = { habitId: (local?.habitId as string) ?? habitId, day: (local?.day as string) ?? day }
      if (full) for (const p of Object.keys(d)) u[p] = o.f[p] ?? this.clock()
    } else {
      if (!local) return null
      const here = flat(t, toCloud(t, local))
      const parts = full ? Object.keys(here) : Object.keys(o.f)
      const f: Fields = {}
      for (const p of parts) {
        f[p] = p in here ? here[p] : REMOVE
        u[p] = p in here || !p.startsWith('steps.') ? o.f[p] ?? this.clock() : REMOVE
      }
      d = unflat(t, f)
      if (t === 'goals' && !Object.keys(d.steps as object).length && !full) delete d.steps
    }
    const data: Record<string, unknown> = { t, k, e: this.epoch, g, x: false, at: SERVER_TIME, u, d }
    if (counted) {
      const n = Object.keys(o.f).filter((p) => p.startsWith('n.')).map((p) => p.slice(2))
      const s = Object.keys(o.f).filter((p) => p.startsWith('s.')).map((p) => p.slice(2))
      if (n.length) data.n = Object.fromEntries(n.map((dev) => [dev, m!.n?.[dev] ?? 0]))
      if (s.length) data.s = Object.fromEntries(s.map((x) => [x, m!.s?.[x] ? m!.s[x] : REMOVE]))
    }
    const text = t === 'journal' && typeof d.text === 'string' ? d.text : undefined
    return { w: { col: 'rows', id: o.k, merge: true, data }, sent: { o, g, x: false, u: Object.fromEntries(Object.entries(u).filter(([, v]) => v !== REMOVE)) as Record<string, number>, text } }
  }

  /** Upload everything queued, in groups; returns how many rows were sent. */
  async push() {
    const queue = (await this.db.outbox.toArray()).filter((o) => !o.aside && !isPhoto(o.k)).sort((a, b) => a.grp - b.grp)
    const groups: { w: Write; sent: Sent }[][] = []
    let cur: { w: Write; sent: Sent }[] = []
    let grp: number | undefined
    for (const o of queue) {
      const w = await this.writeFor(o)
      if (!w) { await this.tx(async () => { const c = await this.db.outbox.get(o.k); if (c?.v === o.v) await this.db.outbox.delete(o.k) }); continue }
      if (o.grp !== grp && cur.length) { groups.push(cur); cur = [] }
      grp = o.grp
      cur.push(w)
    }
    if (cur.length) groups.push(cur)
    // pack groups into batches under Firestore's limits, never splitting a group
    let batch: typeof groups = []
    let n = 0, bytes = 0, sent = 0
    const size = (g: { w: Write }[]) => g.reduce((a, x) => a + JSON.stringify(x.w.data, (_, v) => (typeof v === 'symbol' ? 0 : v)).length, 0)
    // shortcut: a single change bigger than a batch (a backup of thousands of rows) is cut into batches; its parts may land apart
    for (const whole of groups) for (let i = 0; i < whole.length; i += MAX_WRITES) {
      const g = whole.slice(i, i + MAX_WRITES)
      const s = size(g)
      if (batch.length && (n + g.length > MAX_WRITES || bytes + s > MAX_BYTES)) { sent += await this.send(batch); batch = []; n = 0; bytes = 0 }
      batch.push(g); n += g.length; bytes += s
    }
    if (batch.length) sent += await this.send(batch)
    return sent
  }

  /** Send groups as one batch. If the cloud refuses it, split it to find the refused group, set that aside, send the rest. */
  private async send(groups: { w: Write; sent: Sent }[][], retried = false): Promise<number> {
    const all = groups.flat()
    const t0 = this.now()
    try {
      await this.remote.commit(all.map((x) => x.w))
    } catch (e) {
      if ((e as RemoteError).code !== 'permission-denied') throw e
      if (groups.length > 1) {
        const half = Math.ceil(groups.length / 2)
        return (await this.send(groups.slice(0, half))) + (await this.send(groups.slice(half)))
      }
      if (!retried && all.every((x) => x.w.col === 'rows')) {
        // maybe it changed in the cloud since the fetch (deleted, say): merge what is there now, then try once more
        // (fetched first: a database step can't wait on the network)
        const now = await Promise.all(all.map((x) => this.remote.get('rows', x.w.id)))
        await this.tx(async () => { for (const d of now) if (d && d.e === this.epoch) await this.merge(d) })
        const again = (await Promise.all(all.map((x) => this.db.outbox.get(x.w.id).then((o) => (o && !o.aside ? this.writeFor(o) : null))))).filter((x) => x) as { w: Write; sent: Sent }[]
        return again.length ? this.send([again], true) : 0
      }
      await this.tx(async () => {
        for (const x of all) {
          const o = await this.db.outbox.get(x.sent.o.k)
          const [t, k] = split(x.sent.o.k)
          if (o) await this.db.outbox.put({ ...o, aside: x.w.col === 'photos' ? 'the cloud refused it' : refusal(t, await this.local(t, k)) })
        }
      })
      return 0
    }
    this.sent = { ids: new Set(all.map((x) => x.w.id)), mid: (t0 + this.now()) / 2 }
    // confirmed: clear exactly what was sent (a change made meanwhile stays queued)
    await this.tx(async () => {
      for (const { sent } of all) {
        const id = sent.o.k
        const m: SyncMeta = (await this.db.syncmeta.get(id)) ?? { k: id, g: 0, u: {} }
        await this.db.syncmeta.put({ ...m, g: sent.g, x: sent.x, c: true, u: sent.x ? {} : { ...m.u, ...sent.u }, ...(sent.text != null ? { jb: sent.text } : {}) })
        const cur = await this.db.outbox.get(id)
        if (!cur) continue
        for (const [p, time] of Object.entries(sent.o.f)) if (cur.f[p] === time) delete cur.f[p]
        if (sent.x && cur.del && cur.v === sent.o.v) delete cur.del
        if (!Object.keys(cur.f).length && !cur.del) await this.db.outbox.delete(id)
        else await this.db.outbox.put(cur)
      }
    })
    return all.length
  }

  // ---------- the whole cycle ----------

  async report(state: SyncState, error?: string): Promise<Report> {
    const out = await this.db.outbox.toArray()
    const aside: Aside[] = []
    for (const o of out.filter((x) => x.aside)) {
      const [t, k] = split(o.k)
      aside.push({ k: o.k, what: describe(t, await this.local(t, k)), reason: o.aside! })
    }
    return { state, waiting: out.filter((x) => !x.aside).length, aside, dropped: this.dropped, error, at: state === 'idle' ? Date.now() : undefined }
  }

  /** Check the cloud is still ours to upload to, then fetch, merge and upload. */
  async cycle(): Promise<Report> {
    let meta: CloudMeta | null
    try {
      meta = await this.remote.meta()
      if (!meta) return this.report('nocloud')
      if (meta.v > FORMAT) return this.report('update')
      if (meta.epoch !== this.epoch) return this.report('replaced')
      if (!this.measured) await this.ping(meta)
      await this.pull()
      if (await this.push()) await this.pull()
      await this.pullPhotos()
      await this.pushPhotos()
      return this.report('idle')
    } catch (e) {
      const code = (e as RemoteError).code
      if (code === 'unavailable' || code === 'deadline-exceeded') return this.report('offline')
      if (code === 'unauthenticated') return this.report('signin')
      if (code === 'resource-exhausted') return this.report('error', "Today's free cloud allowance is used up. Your changes are safe on this device and will upload tomorrow.")
      console.error(e)
      return this.report('error', "Couldn't reach your cloud copy. Your changes are safe on this device and will upload later.")
    }
  }

  // ---------- photos: the smaller copy goes up once; a device keeps its own full-size photo ----------

  ppos: number | null = null
  async pullPhotos() {
    const docs = await this.remote.fetch('photos', this.ppos == null ? null : this.ppos - this.overlap)
    let pos = this.ppos
    const changed: string[] = []
    for (const d of docs) {
      pos = Math.max(pos ?? 0, d.at)
      if (d.e !== this.epoch) continue
      await this.tx(async () => {
        const id = `photos~${d.k}`
        const m = await this.db.syncmeta.get(id)
        if (m && d.g < m.g) return
        const o = await this.db.outbox.get(id)
        if (d.x) {
          // deleted elsewhere: that wins, unless this device already knew of the delete and undid it since
          if (m?.x && m.g >= d.g && o && !o.del) return
          if (o && !o.del) { await this.db.outbox.delete(id); this.dropped++ }
          if (await this.db.photos.get(d.k)) { await this.db.photos.delete(d.k); changed.push(d.k) }
        } else if (!(await this.db.photos.get(d.k)) && !o?.del) {
          const type = String(d.d.type)
          await this.db.photos.put({ id: d.k, blob: new Blob([d.data as Uint8Array<ArrayBuffer>], { type }), w: Number(d.d.w), h: Number(d.d.h) })
          changed.push(d.k)
        }
        await this.db.syncmeta.put({ k: id, g: d.g, x: d.x, c: true, u: {} })
      })
    }
    this.ppos = pos
    await this.save('ppos', pos)
    if (changed.length) await this.opts.onChange?.({ photos: changed }, false)
  }
  async pushPhotos() {
    const queue = (await this.db.outbox.toArray()).filter((o) => !o.aside && isPhoto(o.k))
    for (const o of queue) {
      const k = o.k.slice('photos~'.length)
      const m = await this.db.syncmeta.get(o.k)
      const local = await this.db.photos.get(k)
      let w: Write | null = null, g = m?.g ?? 0, x = false
      if (o.del || !local) {
        if (m?.c && !m.x) { g = m.g + 1; x = true; w = { col: 'photos', id: k, merge: false, data: { k, e: this.epoch, g, x: true, at: SERVER_TIME, d: {} } } }
      } else {
        if (m?.x) g = m.g + 1 // an undo brings it back above the delete
        const small = await (this.opts.shrink ?? shrinkPhoto)(local.blob, local.w, local.h)
        w = { col: 'photos', id: k, merge: false, data: { k, e: this.epoch, g, x: false, at: SERVER_TIME, d: { w: small.w, h: small.h, type: small.type }, data: small.data } }
      }
      if (!w) { await this.tx(async () => { const c = await this.db.outbox.get(o.k); if (c?.v === o.v) await this.db.outbox.delete(o.k) }); continue }
      await this.send([[{ w, sent: { o, g, x, u: {} } }]])
    }
  }

  /** Forget a set-aside row's refusal so it is tried again. */
  async retry(k: string) { const o = await this.db.outbox.get(k); if (o) { delete o.aside; await this.db.outbox.put(o) } }
}

interface Sent { o: OutRow; g: number; x: boolean; u: Record<string, number>; text?: string }

export { RemoteError }
export type { Doc }
