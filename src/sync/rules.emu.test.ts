// firestore.rules against the Firestore emulator, with a made-up demo- project: never the real one.
// Run with `npm run test:rules` (it starts the emulator and stops it after).
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app'
import {
  Bytes, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, serverTimestamp, setDoc, writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { LIMITS } from './limits'

const PROJECT = 'demo-hearthbloom'
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':')
const apps: FirebaseApp[] = []
const as = (uid: string | null): Firestore => {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo' }, `app-${uid}-${apps.length}`)
  apps.push(app)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, host, Number(port), uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined)
  return db
}
const alice = as('alice')
const bob = as('bob')
const nobody = as(null)
afterAll(() => Promise.all(apps.map(deleteApp)))

const denied = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 'permission-denied' })
const clear = () => fetch(`http://${host}:${port}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
const meta = (db: Firestore, uid = 'alice') => doc(db, `users/${uid}/meta/state`)
const rowRef = (db: Firestore, id: string, uid = 'alice') => doc(db, `users/${uid}/rows/${id}`)
const row = (t: string, k: string, d: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ t, k, e: 1, g: 0, x: false, at: serverTimestamp(), u: {}, d, ...extra })
const put = (db: Firestore, t: string, k: string, d: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  setDoc(rowRef(db, `${t}~${k}`), row(t, k, d, extra))

/** One valid row of every table, the way the app stores them (keys live in the document id, not in d). */
const SAMPLES: [string, string, Record<string, unknown>, Record<string, unknown>?][] = [
  ['habits', 'h1', { name: 'Water', icon: 'droplet', color: 'sky', type: 'count', target: 8, unit: 'glasses', order: 0, archived: false, role: 'water' }],
  ['entries', 'e1', { habitId: 'h1', day: '2026-12-25' }, { n: { devA: 3, devB: -1 }, s: { '1766660000000': 600 } }],
  ['entries', 'e2', { habitId: 'h2', day: '2026-12-25', value: 1 }],
  ['timers', 'h3', { startedAt: 1766660000000 }],
  ['sleep', '2026-12-25', { minutes: 450 }],
  ['moods', '2026-12-25', { mood: 4, note: 'calm' }],
  ['books', 'b1', { title: 'Piranesi', author: 'Susanna Clarke', pages: 272, page: 40, status: 'reading', addedAt: 1, log: { '2026-12-25': 40 } }],
  ['expenses', 'x1', { amount: 25000, label: 'Groceries', category: 'food', day: '2026-12-25', month: '2026-12', at: 1 }],
  ['vision', 'v1', { title: 'Lisbon', step: 'Save', progress: 30, art: 'boat', photoId: 'p1', order: 0, x: 0.2, y: 40, tilt: -2 }],
  ['plans', 't1', { kind: 'task', title: 'Water plants', day: '2026-12-25', at: 1, repeat: 'daily', order: 2, nextId: 't1:2', dom: 25, note: 'the fern too', done: true, doneAt: 2 }],
  ['plans', 'ev1', { kind: 'event', title: 'Dentist', day: '2026-12-26', start: 900, end: 960, at: 1, goalId: 'g1', stepId: 's1' }],
  ['notes', 'n1', { text: 'Buy oats', pinned: true, at: 1, updated: 1 }],
  ['journal', '2026-12-25', { text: 'A quiet day.', good: ['tea', 'snow', ''], updated: 1, ticked: true }],
  ['goals', 'g1', { title: 'Run 5k', target: '2027-03-01', steps: { s1: { text: 'Buy shoes', done: true, i: 0 } }, at: 1, order: 0 }],
  ['resets', '2026-12-20', { step: 2, well: 'Slept well', wait: ['t1'], next: 'Rest', moved: { t1: 'keep' }, updated: 1 }],
  ['prefs', 'currency', { value: 'INR' }],
  ['prefs', 'chips', { value: [{ label: 'Tea', amount: 2000, category: 'food' }] }],
  ['prefs', 'goal:2026', { value: 12 }],
  ['prefs', 'currentBook', { value: null }],
  ['settings', 'settings', { name: 'Sam', time: 'auto' }],
]

beforeEach(async () => {
  await clear()
  await setDoc(meta(alice), { epoch: 1, v: 1, at: serverTimestamp() })
})

describe('who may read and write', () => {
  it('signed out: nothing at all', async () => {
    await denied(getDoc(meta(nobody)))
    await denied(getDocs(collection(nobody, 'users/alice/rows')))
    await denied(setDoc(rowRef(nobody, 'notes~n1'), row('notes', 'n1', { text: 'hi' })))
    await denied(setDoc(doc(nobody, 'users/anyone/meta/state'), { epoch: 1, v: 1, at: serverTimestamp() }))
  })
  it("another account: can't read, write, list or delete alice's data", async () => {
    await put(alice, 'notes', 'n1', { text: 'mine' })
    await denied(getDoc(rowRef(bob, 'notes~n1')))
    await denied(getDocs(collection(bob, 'users/alice/rows')))
    await denied(setDoc(rowRef(bob, 'notes~n2'), row('notes', 'n2', { text: 'yours?' })))
    await denied(deleteDoc(rowRef(bob, 'notes~n1')))
    await denied(getDoc(meta(bob)))
    // bob's own space works, and stays separate
    await setDoc(meta(bob, 'bob'), { epoch: 1, v: 1, at: serverTimestamp() })
    expect((await getDocs(collection(bob, 'users/bob/rows'))).size).toBe(0)
  })
  it('anything outside users/{uid}/meta, rows and photos is refused, even for the owner', async () => {
    await denied(setDoc(doc(alice, 'users/alice'), { a: 1 }))
    await denied(setDoc(doc(alice, 'users/alice/other/x'), { a: 1 }))
    await denied(setDoc(doc(alice, 'public/x'), { a: 1 }))
  })
})

describe('rows', () => {
  it('a row of every table is accepted, and reads back', async () => {
    for (const [t, k, d, extra] of SAMPLES) await put(alice, t, k, d, extra)
    expect((await getDocs(collection(alice, 'users/alice/rows'))).size).toBe(SAMPLES.length)
  })
  it('the document id must be table~key', async () => {
    await denied(setDoc(rowRef(alice, 'notes~other'), row('notes', 'n1', { text: 'a' })))
    await denied(setDoc(rowRef(alice, 'n1'), row('notes', 'n1', { text: 'a' })))
  })
  it('unknown tables, unknown fields and missing fields are refused', async () => {
    await denied(put(alice, 'passwords', 'p', {}))
    await denied(put(alice, 'notes', 'n1', { text: 'a', colour: 'red' }))
    await denied(put(alice, 'notes', 'n1', { pinned: true }))
    await denied(setDoc(rowRef(alice, 'notes~n1'), { ...row('notes', 'n1', { text: 'a' }), extra: 1 }))
    const { u: _, ...noU } = row('notes', 'n1', { text: 'a' })
    await denied(setDoc(rowRef(alice, 'notes~n1'), noU))
  })
  it('wrong types are refused', async () => {
    await denied(put(alice, 'notes', 'n1', { text: 42 }))
    await denied(put(alice, 'habits', 'h', { name: 'W', type: 'sometimes', target: 1, order: 0, archived: false }))
    await denied(put(alice, 'habits', 'h', { name: 'W', type: 'count', target: 0, order: 0, archived: false }))
    await denied(put(alice, 'moods', '2026-12-25', { mood: 6 }))
    await denied(put(alice, 'moods', 'yesterday', { mood: 3 }))
    await denied(put(alice, 'plans', 'p', { kind: 'task', title: 'T', repeat: 'hourly' }))
    await denied(put(alice, 'plans', 'p', { kind: 'task', title: 'T', day: '25/12/2026' }))
    await denied(put(alice, 'vision', 'v', { progress: 101 }))
    await denied(put(alice, 'entries', 'e', { habitId: 'h', day: '2026-12-25', value: -1 }))
    await denied(put(alice, 'settings', 'other', { name: 'Sam' }))
    await denied(put(alice, 'prefs', 'x', { value: { a: 1 } }))
    await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'a' }, { g: 1.5 })))
    await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'a' }, { e: '1' })))
  })
  it('counts and timer sessions are only for habit logs', async () => {
    await denied(put(alice, 'notes', 'n1', { text: 'a' }, { n: { devA: 1 } }))
    await denied(put(alice, 'books', 'b', { title: 'B', pages: 1, page: 0, status: 'want' }, { s: { x: 1 } }))
    await denied(put(alice, 'entries', 'e', { habitId: 'h', day: '2026-12-25' }, { n: 'lots' }))
  })
  it('text exactly at each limit is accepted; one character more is refused', async () => {
    const cases: [string, string, (s: string) => Record<string, unknown>, number][] = [
      ['notes', 'n1', (s) => ({ text: s }), LIMITS.notes.text],
      ['journal', '2026-12-25', (s) => ({ text: s }), LIMITS.journal.text],
      ['plans', 'p1', (s) => ({ kind: 'task', title: s }), LIMITS.plans.title],
      ['plans', 'p2', (s) => ({ kind: 'task', title: 'T', note: s }), LIMITS.plans.note],
      ['habits', 'h1', (s) => ({ name: s, type: 'check', target: 1, order: 0, archived: false }), LIMITS.habits.name],
      ['books', 'b1', (s) => ({ title: s, pages: 1, page: 0, status: 'want' }), LIMITS.books.title],
      ['resets', '2026-12-20', (s) => ({ well: s }), LIMITS.resets.well],
      ['settings', 'settings', (s) => ({ name: s }), LIMITS.settings.name],
    ]
    for (const [t, k, d, max] of cases) {
      await put(alice, t, k, d('é'.repeat(max)))
      await denied(put(alice, t, k, d('é'.repeat(max + 1))))
    }
    await put(alice, 'journal', '2026-12-24', { good: ['a', 'b', 'c'] })
    await denied(put(alice, 'journal', '2026-12-24', { good: ['a', 'b', 'c', 'd'] }))
    const steps = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, { text: 'a', done: false, i }]))
    await put(alice, 'goals', 'g1', { title: 'G', steps: steps(LIMITS.goals.steps) })
    await denied(put(alice, 'goals', 'g1', { title: 'G', steps: steps(LIMITS.goals.steps + 1) }))
    await denied(put(alice, 'prefs', 'chips', { value: Array(LIMITS.prefs.chips + 1).fill('a') }))
    await denied(setDoc(rowRef(alice, `notes~${'k'.repeat(LIMITS.key + 1)}`), row('notes', 'k'.repeat(LIMITS.key + 1), { text: 'a' })))
  })
  it('the biggest journal page fits in one document, written in four-byte characters', async () => {
    await put(alice, 'journal', '2026-12-25', { text: '🌱'.repeat(LIMITS.journal.text / 2), good: ['x'.repeat(200), 'y'.repeat(200), 'z'.repeat(200)], updated: 1 })
    expect((await getDoc(rowRef(alice, 'journal~2026-12-25'))).data()?.d.text.length).toBe(LIMITS.journal.text)
  })
  it('"at" must be the server\'s time, never the device\'s', async () => {
    // shortcut: `==` is the closest check rules allow; the emulator keeps milliseconds, so a guess within a
    // few ms of the server's clock can pass there (Firestore itself keeps microseconds). The app never sends its own.
    for (const at of [new Date(Date.now() - 86_400_000), new Date(Date.now() + 60_000), Date.now()]) {
      await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'a' }, { at })))
    }
  })
})

describe('deletes and generations', () => {
  it('a delete is a marker with no data', async () => {
    await put(alice, 'notes', 'n1', { text: 'a' })
    await setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', {}, { g: 1, x: true }))
    await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'still here' }, { g: 2, x: true })))
  })
  it('a late edit from before the delete is refused; an undo (next generation) is accepted', async () => {
    await put(alice, 'notes', 'n1', { text: 'a' })
    await setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', {}, { g: 1, x: true }))
    await denied(put(alice, 'notes', 'n1', { text: 'late edit' }))                                 // g 0
    await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'b' }, { g: 1 }))) // same g, not deleted
    await setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'a' }, { g: 2 }))           // undo
    await setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'edited' }, { g: 2 }))      // edits after it
    await denied(setDoc(rowRef(alice, 'notes~n1'), row('notes', 'n1', { text: 'old' }, { g: 1 })))
  })
})

describe('epoch', () => {
  it('rows must carry the current epoch; once raised, older uploads are refused', async () => {
    await put(alice, 'notes', 'n1', { text: 'a' })
    await setDoc(meta(alice), { epoch: 2, v: 1, at: serverTimestamp() })
    await denied(put(alice, 'notes', 'n2', { text: 'from a stale device' }))
    await setDoc(rowRef(alice, 'notes~n2'), row('notes', 'n2', { text: 'after asking' }, { e: 2 }))
    await denied(setDoc(rowRef(alice, 'notes~n3'), row('notes', 'n3', { text: 'ahead' }, { e: 3 })))
  })
  it('the epoch and format version never go down, and meta/state is never deleted', async () => {
    await setDoc(meta(alice), { epoch: 3, v: 2, at: serverTimestamp() })
    await denied(setDoc(meta(alice), { epoch: 2, v: 2, at: serverTimestamp() }))
    await denied(setDoc(meta(alice), { epoch: 3, v: 1, at: serverTimestamp() }))
    await denied(setDoc(meta(alice), { epoch: 4, v: 2, at: new Date() }))
    await denied(setDoc(meta(alice), { epoch: 4, v: 2, at: serverTimestamp(), devices: [] }))
    await denied(deleteDoc(meta(alice)))
  })
  it('before meta/state exists, no rows can be written', async () => {
    await clear()
    await denied(put(alice, 'notes', 'n1', { text: 'a' }))
  })
  it('the owner may delete rows ("Delete my cloud data")', async () => {
    await put(alice, 'notes', 'n1', { text: 'a' })
    await deleteDoc(rowRef(alice, 'notes~n1'))
    expect((await getDoc(rowRef(alice, 'notes~n1'))).exists()).toBe(false)
  })
})

describe('photos', () => {
  const ph = (k: string, data: Uint8Array, extra: Record<string, unknown> = {}) =>
    setDoc(doc(alice, `users/alice/photos/${k}`), { k, e: 1, g: 0, x: false, at: serverTimestamp(), d: { w: 1280, h: 960, type: 'image/jpeg' }, data: Bytes.fromUint8Array(data), ...extra })
  it('a copy up to 1,000,000 bytes is accepted; one byte more is refused', async () => {
    await ph('p1', new Uint8Array(LIMITS.photo))
    await denied(ph('p2', new Uint8Array(LIMITS.photo + 1)))
  })
  it('only JPEG, PNG and WebP, as bytes', async () => {
    await denied(ph('p1', new Uint8Array(10), { d: { w: 1, h: 1, type: 'image/svg+xml' } }))
    await denied(setDoc(doc(alice, 'users/alice/photos/p1'), { k: 'p1', e: 1, g: 0, x: false, at: serverTimestamp(), d: { w: 1, h: 1, type: 'image/jpeg' }, data: 'aGk=' }))
    await denied(ph('other', new Uint8Array(10), { k: 'p1' }))
  })
  it("another account can't read them", async () => {
    await ph('p1', new Uint8Array(10))
    await denied(getDoc(doc(bob, 'users/alice/photos/p1')))
  })
})

describe('a full batch of 500 rows', () => {
  // realistic sizes, every table, each row checked against the epoch in meta/state
  const batchOf = (db: Firestore, n: number, bad?: number) => {
    const b = writeBatch(db)
    for (let i = 0; i < n; i++) {
      const [t, k, d, extra] = SAMPLES[i % SAMPLES.length]
      const key = ['sleep', 'moods', 'journal', 'resets'].includes(t) ? `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` : t === 'settings' ? 'settings' : `${k}-${i}`
      const data = t === 'journal' ? { ...d, text: 'A long day. '.repeat(1500) } : d
      b.set(rowRef(db, `${t}~${key}`), row(t, key, i === bad ? { ...data, nope: true } : data, extra), { merge: true })
    }
    return b
  }
  it('passes the rules in one commit, without hitting rule limits', async () => {
    const t0 = performance.now()
    await batchOf(alice, 500).commit()
    console.log(`    500-row batch: committed in ${Math.round(performance.now() - t0)} ms`)
    const rows = await getDocs(collection(alice, 'users/alice/rows'))
    expect(rows.size).toBeGreaterThan(400) // day-keyed tables repeat some keys
  })
  it('one bad row refuses the whole batch, so the uploader has to split it to find that row', async () => {
    await denied(batchOf(alice, 500, 137).commit())
    expect((await getDocs(collection(alice, 'users/alice/rows'))).size).toBe(0)
  })
})
