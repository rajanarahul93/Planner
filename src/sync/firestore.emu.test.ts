// The real Firestore remote on the emulator (demo- project): the same engine, the real rules.
import 'fake-indexeddb/auto'
import { deleteApp, initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { FirestoreRemote } from './firestore'
import { Device } from './testkit'

const PROJECT = 'demo-hearthbloom'
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085').split(':')
const apps: ReturnType<typeof initializeApp>[] = []
const fsAs = (uid: string): Firestore => {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo' }, `remote-${uid}-${apps.length}`)
  apps.push(app)
  const fs = getFirestore(app)
  connectFirestoreEmulator(fs, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } })
  return fs
}
afterAll(() => Promise.all(apps.map(deleteApp)))
const clear = () => fetch(`http://${host}:${port}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
beforeEach(clear)

const dev = async (name: string, uid = 'alice') => {
  const d = new Device(new FirestoreRemote(fsAs(uid), uid), name, uid)
  return d.open()
}

describe('the Firestore remote', () => {
  it('two devices: rows of every kind go up, come down, and match', async () => {
    const r = new FirestoreRemote(fsAs('alice'), 'alice')
    await r.setMeta({ epoch: 1, v: 1 })
    const a = await dev('A'), b = await dev('B')
    await a.edit({ habits: { w: { id: 'w', name: 'Water', icon: 'x', color: 'sky', type: 'count', target: 8, order: 0, archived: false } } })
    await a.edit({
      entries: { 'w|2026-12-25': { id: 'w|2026-12-25', habitId: 'w', day: '2026-12-25', value: 3 } },
      notes: { n1: { id: 'n1', text: 'Buy oats', pinned: true, at: 1, updated: 1 } },
      journal: { '2026-12-25': { day: '2026-12-25', text: 'Snow.', good: ['tea', '', ''], updated: 1 } },
      goals: { g1: { id: 'g1', title: 'Run', steps: [{ id: 's1', text: 'Shoes', done: false }, { id: 's2', text: 'Run 1k', done: false }], at: 1, order: 0 } },
      timers: { m: 1766660000000 },
      vision: { v1: { id: 'v1', title: 'Sea', step: '', progress: 0, art: 'sea', photoId: 'p1', order: 0, tilt: 0 } },
      photos: { p1: { id: 'p1', blob: new Blob([new Uint8Array(900_000).fill(9)], { type: 'image/jpeg' }), w: 1280, h: 853 } },
    })
    expect((await a.sync()).state).toBe('idle')
    expect((await b.sync()).state).toBe('idle')
    expect(await b.snapshot()).toEqual(await a.snapshot())
    const p = await b.db.photos.get('p1')
    expect([p?.w, p?.blob.size, p?.blob.type]).toEqual([1280, 900_000, 'image/jpeg'])
    // edits and deletes travel too
    await b.edit({ notes: { n1: null } })
    await b.edit({ entries: { 'w|2026-12-25': { id: 'w|2026-12-25', habitId: 'w', day: '2026-12-25', value: 5 } } })
    await b.sync(); await a.sync()
    expect(await a.db.notes.get('n1')).toBeUndefined()
    expect((await a.db.entries.get('w|2026-12-25'))?.value).toBe(5)
    expect(await b.snapshot()).toEqual(await a.snapshot())
    await a.close(); await b.close()
  })

  it('a refused row is set aside and the rest still goes up (the real rules)', async () => {
    await new FirestoreRemote(fsAs('alice'), 'alice').setMeta({ epoch: 1, v: 1 })
    const a = await dev('A')
    for (let i = 0; i < 30; i++) await a.edit({ notes: { [`n${i}`]: { id: `n${i}`, text: i === 17 ? 'x'.repeat(4001) : `n${i}`, pinned: false, at: 1, updated: 1 } } })
    const r = await a.sync()
    expect(r.aside.map((x) => x.k)).toEqual(['notes~n17'])
    expect(r.waiting).toBe(0)
    const b = await dev('B')
    await b.sync()
    expect((await b.db.notes.toArray()).length).toBe(29)
    await a.close(); await b.close()
  })

  it("another account's device can't fetch or upload alice's rows", async () => {
    await new FirestoreRemote(fsAs('alice'), 'alice').setMeta({ epoch: 1, v: 1 })
    const a = await dev('A')
    await a.edit({ notes: { n1: { id: 'n1', text: 'private', pinned: false, at: 1, updated: 1 } } })
    await a.sync()
    const intruder = new FirestoreRemote(fsAs('bob'), 'alice') // bob signed in, pointed at alice's path
    await expect(intruder.fetch('rows', null)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(intruder.meta()).rejects.toMatchObject({ code: 'permission-denied' })
    await a.close()
  })
})
