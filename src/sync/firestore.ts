// The cloud: Firestore, under users/{uid}. Imported only once someone signs in, so Today never loads Firebase.
import {
  Bytes, collection, deleteField, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, startAfter, Timestamp, where,
  writeBatch, type DocumentSnapshot, type Firestore, type QueryConstraint,
} from 'firebase/firestore'
import { REMOVE, RemoteError, SERVER_TIME, type CloudMeta, type Col, type Doc, type Remote, type Write } from './remote'

const PAGE = 300
// Firestore keeps an offline write waiting forever and retries it itself; sync needs an answer, so it gives up
// after this and tries again later. A write that lands later anyway is harmless: every write sets totals.
const PATIENCE = 20_000

const timed = <T,>(p: Promise<T>): Promise<T> => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.reject(new RemoteError('unavailable', 'offline'))
  let t: ReturnType<typeof setTimeout>
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new RemoteError('unavailable', 'no answer')), PATIENCE) })])
    .finally(() => clearTimeout(t))
    .catch((e) => { throw e instanceof RemoteError ? e : new RemoteError((e as { code?: string }).code ?? 'unknown', (e as Error).message) })
}

/** Our placeholders as Firestore's. */
const out = (v: unknown): unknown => {
  if (v === SERVER_TIME) return serverTimestamp()
  if (v === REMOVE) return deleteField()
  if (v instanceof Uint8Array) return Bytes.fromUint8Array(v)
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, out(x)]))
  return v
}
const toDoc = (s: DocumentSnapshot): Doc => {
  const d = s.data({ serverTimestamps: 'estimate' })!
  return { ...d, id: s.id, at: (d.at as Timestamp).toMillis(), ...(d.data instanceof Bytes ? { data: d.data.toUint8Array() } : {}) } as Doc
}

export class FirestoreRemote implements Remote {
  constructor(private fs: Firestore, private uid: string) {}
  private col(c: Col) { return collection(this.fs, 'users', this.uid, c) }
  private metaRef() { return doc(this.fs, 'users', this.uid, 'meta', 'state') }

  async meta(): Promise<CloudMeta | null> {
    const s = await timed(getDoc(this.metaRef()))
    return s.exists() ? { epoch: s.get('epoch'), v: s.get('v'), at: (s.get('at', { serverTimestamps: 'estimate' }) as Timestamp | null)?.toMillis() } : null
  }
  async setMeta(m: CloudMeta) { await timed(setDoc(this.metaRef(), { epoch: m.epoch, v: m.v, at: serverTimestamp() })) }
  async commit(ws: Write[]) {
    const b = writeBatch(this.fs)
    for (const w of ws) {
      const ref = doc(this.col(w.col), w.id)
      if (w.data == null) b.delete(ref)
      else b.set(ref, out(w.data) as Record<string, unknown>, { merge: w.merge })
    }
    await timed(b.commit())
  }
  async fetch(c: Col, after: number | null): Promise<Doc[]> {
    const docs: Doc[] = []
    let last: DocumentSnapshot | undefined
    for (;;) {
      const q: QueryConstraint[] = [...(after != null ? [where('at', '>', Timestamp.fromMillis(after))] : []), orderBy('at'), limit(PAGE), ...(last ? [startAfter(last)] : [])]
      const page = await timed(getDocs(query(this.col(c), ...q)))
      docs.push(...page.docs.map(toDoc))
      if (page.size < PAGE) return docs
      last = page.docs[page.size - 1]
    }
  }
  async get(c: Col, id: string) { const s = await timed(getDoc(doc(this.col(c), id))); return s.exists() ? toDoc(s) : null }
  async clear(c: Col) {
    for (;;) {
      const page = await timed(getDocs(query(this.col(c), limit(400))))
      if (page.empty) return
      const b = writeBatch(this.fs)
      for (const d of page.docs) b.delete(d.ref)
      await timed(b.commit())
    }
  }
}
