// The cloud as sync sees it. The real one is Firestore (firestore.ts, loaded only when someone signs in);
// FakeCloud below keeps the same rules in memory, for tests that run many devices thousands of times.
import { LIMITS } from './limits'

/** Placeholders the remote fills in: the server's time, and "remove this field". */
export const SERVER_TIME = Symbol('server time')
export const REMOVE = Symbol('remove')

export type Col = 'rows' | 'photos'
export interface Doc {
  id: string
  t?: string
  k: string
  e: number
  g: number
  x: boolean
  /** the server's time of the last write, in ms */
  at: number
  u?: Record<string, number>
  d: Record<string, unknown>
  n?: Record<string, number>
  s?: Record<string, number>
  data?: Uint8Array
}
export interface Write { col: Col; id: string; data: Record<string, unknown> | null; merge: boolean }
export interface CloudMeta { epoch: number; v: number; /** server time of its last write, ms */ at?: number }

export interface Remote {
  meta(): Promise<CloudMeta | null>
  /** Create or raise meta/state; never lower. */
  setMeta(m: CloudMeta): Promise<void>
  /** All or nothing. Fails with { code } like Firestore: 'permission-denied' for a refused row, 'unavailable' offline. */
  commit(ws: Write[]): Promise<void>
  /** Every document written after `after` (ms, server time), oldest first. */
  fetch(col: Col, after: number | null): Promise<Doc[]>
  get(col: Col, id: string): Promise<Doc | null>
  /** Delete every document in a collection ("Delete my cloud data"). */
  clear(col: Col): Promise<void>
}

export class RemoteError extends Error {
  constructor(public code: string, message = code) { super(message) }
}

type Store = { meta: CloudMeta | null; rows: Map<string, Doc>; photos: Map<string, Doc> }

/**
 * An in-memory cloud with the rules of firestore.rules that matter to merging: the epoch, generations,
 * delete markers, the server's time, size limits, all-or-nothing batches. One per account; `as(uid)`
 * gives a client for an account, and `offline` makes every call fail as if the network were gone.
 */
export class FakeCloud {
  private accounts = new Map<string, Store>()
  private clock = 1_000_000
  /** `time`: the real time the server keeps (tests move it); without one, a counter */
  constructor(private time?: () => number) {}
  /** the server's time; strictly increasing per commit */
  now() { return (this.clock = Math.max(this.clock + 1, this.time?.() ?? 0)) }
  store(uid: string): Store {
    let s = this.accounts.get(uid)
    if (!s) this.accounts.set(uid, (s = { meta: null, rows: new Map(), photos: new Map() }))
    return s
  }
  as(uid: string): FakeRemote { return new FakeRemote(this, uid) }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array)
/** Merge like Firestore's set(..., { merge: true }): maps merge key by key, REMOVE deletes, SERVER_TIME is `time`. */
const mergeInto = (base: Record<string, unknown>, patch: Record<string, unknown>, time: number) => {
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === REMOVE) delete out[k]
    else if (v === SERVER_TIME) out[k] = time
    else if (isObj(v)) out[k] = mergeInto(isObj(out[k]) ? (out[k] as Record<string, unknown>) : {}, v, time)
    else out[k] = v
  }
  return out
}
const resolve = (patch: Record<string, unknown>, time: number) => mergeInto({}, patch, time)

/** The parts of firestore.rules that sync relies on. */
const allowed = (col: Col, id: string, next: Doc, prev: Doc | undefined, meta: CloudMeta | null, time: number) => {
  if (!meta || next.e !== meta.epoch || next.at !== time || !(next.g >= 0)) return false
  if (col === 'rows' && id !== `${next.t}~${next.k}`) return false
  if (prev && (next.g < prev.g || (prev.x && !next.x && next.g === prev.g))) return false
  if (next.x) return Object.keys(next.d ?? {}).length === 0 && next.n == null && next.s == null
  if (Object.keys(next.u ?? {}).length > LIMITS.fields) return false
  if (col === 'photos') return (next.data?.length ?? Infinity) <= LIMITS.photo
  const lim = (LIMITS as unknown as Record<string, Record<string, number>>)[next.t ?? ''] ?? {}
  for (const [f, max] of Object.entries(lim)) {
    const v = (next.d as Record<string, unknown>)[f] ?? (next as unknown as Record<string, unknown>)[f]
    if (typeof v === 'string' && v.length > max) return false
    if (isObj(v) && Object.keys(v).length > max) return false
    if (Array.isArray(v) && v.length > max) return false
  }
  return true
}

export class FakeRemote implements Remote {
  offline = false
  /** writes and reads, as Firestore would bill them */
  reads = 0
  writes = 0
  constructor(private cloud: FakeCloud, private uid: string) {}
  private s() { if (this.offline) throw new RemoteError('unavailable', 'offline'); return this.cloud.store(this.uid) }
  async meta() { const s = this.s(); this.reads++; return s.meta && { ...s.meta } }
  async setMeta(m: CloudMeta) {
    const s = this.s()
    if (s.meta && (m.epoch < s.meta.epoch || m.v < s.meta.v)) throw new RemoteError('permission-denied')
    s.meta = { epoch: m.epoch, v: m.v, at: this.cloud.now() }
    this.writes++
  }
  async commit(ws: Write[]) {
    const s = this.s()
    if (ws.length > 500) throw new RemoteError('invalid-argument', 'more than 500 writes')
    const time = this.cloud.now()
    const staged = new Map<string, Doc | null>()
    for (const w of ws) {
      const key = `${w.col}/${w.id}`
      const prev = staged.has(key) ? staged.get(key) ?? undefined : s[w.col].get(w.id)
      if (w.data == null) { staged.set(key, null); continue }
      const next = { ...(w.merge && prev ? mergeInto(prev as unknown as Record<string, unknown>, w.data, time) : resolve(w.data, time)), id: w.id } as unknown as Doc
      if (!allowed(w.col, w.id, next, prev, s.meta, time)) throw new RemoteError('permission-denied', `refused: ${w.id}`)
      staged.set(key, next)
    }
    for (const [key, doc] of staged) {
      const [col, id] = [key.slice(0, key.indexOf('/')) as Col, key.slice(key.indexOf('/') + 1)]
      doc ? s[col].set(id, structuredClone(doc)) : s[col].delete(id)
    }
    this.writes += ws.length
  }
  async fetch(col: Col, after: number | null) {
    const docs = [...this.s()[col].values()].filter((d) => after == null || d.at > after).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    this.reads += Math.max(1, docs.length)
    return structuredClone(docs)
  }
  async get(col: Col, id: string) { this.reads++; const d = this.s()[col].get(id); return d ? structuredClone(d) : null }
  async clear(col: Col) { const s = this.s(); this.writes += s[col].size; s[col].clear() }
}
