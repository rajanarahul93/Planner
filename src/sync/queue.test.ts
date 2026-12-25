import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { makeBackup } from '../lib/backup'
import { Engine } from './engine'
import { FakeCloud, RemoteError, type Doc, type Remote } from './remote'
import { Device } from './testkit'

const devices: Device[] = []
const setup = async (n = 2) => {
  const cloud = new FakeCloud()
  await cloud.as('alice').setMeta({ epoch: 1, v: 1 })
  const ds = await Promise.all(Array.from({ length: n }, (_, i) => new Device(cloud, 'ABC'[i]).open()))
  devices.push(...ds)
  return { cloud, ds, rows: () => [...cloud.store('alice').rows.values()] }
}
afterEach(async () => { await Promise.all(devices.splice(0).map((d) => d.close())) })
const note = (id: string, text: string) => ({ notes: { [id]: { id, text, pinned: false, at: 1, updated: 1 } } })

describe('the upload queue', () => {
  it('a change is queued in the same step that saves it, and leaves the queue only once the cloud has it', async () => {
    const { ds: [a], rows } = await setup(1)
    a.offline = true
    await a.edit(note('n1', 'Buy oats'))
    expect(await a.waiting()).toBe(1)
    expect((await a.sync()).state).toBe('offline')
    expect(await a.waiting()).toBe(1)
    a.offline = false
    expect((await a.sync()).state).toBe('idle')
    expect(await a.waiting()).toBe(0)
    expect(rows().map((r) => r.d.text)).toEqual(['Buy oats'])
  })

  it('after a reload (a new engine on the same database) the queued change uploads once', async () => {
    const { cloud, ds: [a], rows } = await setup(1)
    a.offline = true
    await a.edit({ entries: { 'w|2026-12-25': { id: 'w|2026-12-25', habitId: 'w', day: '2026-12-25', value: 3 } }, habits: { w: { id: 'w', name: 'Water', icon: 'x', color: 'sky', type: 'count', target: 8, order: 0, archived: false } } })
    const reloaded = new Engine(a.db, cloud.as('alice'), { overlap: 10 })
    await reloaded.open()
    expect(reloaded.device).toBe(a.engine.device) // the same device after a reload
    expect((await reloaded.cycle()).state).toBe('idle')
    expect((await reloaded.cycle()).state).toBe('idle')
    const e = rows().find((r) => r.t === 'entries')!
    expect(Object.values(e.n!)).toEqual([3])
  })

  it('a retry after a lost reply (the cloud saved it, the device never heard) changes nothing: counts are sent as totals, not "add 3"', async () => {
    const { ds: [a, b], cloud } = await setup(2)
    await a.edit({ habits: { w: { id: 'w', name: 'Water', icon: 'x', color: 'sky', type: 'count', target: 8, order: 0, archived: false } } })
    await a.sync(); await b.sync()
    await a.edit({ entries: { 'w|d': { id: 'w|d', habitId: 'w', day: '2026-12-25', value: 3 } } })
    // the commit lands, then the reply is lost
    const real = a.remote.commit.bind(a.remote)
    a.remote.commit = async (ws) => { await real(ws); throw new RemoteError('unavailable') }
    expect((await a.sync()).state).toBe('offline')
    a.remote.commit = real
    await a.sync(); await a.sync(); await b.sync()
    expect((await b.db.entries.get('w|d'))?.value).toBe(3)
    expect((await a.db.entries.get('w|d'))?.value).toBe(3)
    expect(Object.values(cloud.store('alice').rows.get('entries~w|d')!.n!)).toEqual([3])
  })

  it('a change made while its upload is on the way stays queued and goes up next', async () => {
    const { ds: [a], rows } = await setup(1)
    await a.edit(note('n1', 'one'))
    const real = a.remote.commit.bind(a.remote)
    a.remote.commit = async (ws) => { await a.edit(note('n1', 'two')); await real(ws) }
    await a.sync()
    a.remote.commit = real
    expect(await a.waiting()).toBe(1)
    await a.sync()
    expect(rows()[0].d.text).toBe('two')
  })
})

describe('one bad row never blocks the rest', () => {
  it('a refused row is set aside and named in plain words; everything else uploads', async () => {
    const { ds: [a], rows } = await setup(1)
    for (let i = 0; i < 9; i++) await a.edit(note(`n${i}`, `note ${i}`))
    await a.edit(note('long', 'x'.repeat(4001))) // from an old import, longer than the cloud allows
    for (let i = 9; i < 20; i++) await a.edit(note(`n${i}`, `note ${i}`))
    const r = await a.sync()
    expect(r.state).toBe('idle')
    expect(rows().length).toBe(20)
    expect(r.aside).toEqual([{ k: 'notes~long', what: 'the note "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…"', reason: 'it is longer than the cloud allows (4,000 characters)' }])
    // it stays on the device, isn't retried until it changes, and goes up once fixed
    expect((await a.db.notes.get('long'))?.text.length).toBe(4001)
    expect((await a.sync()).aside.length).toBe(1)
    await a.edit(note('long', 'shorter now'))
    expect((await a.sync()).aside).toEqual([])
    expect(rows().length).toBe(21)
  })

  it('rows changed together (a goal step and its task) stay together when a batch is split', async () => {
    const { ds: [a], rows } = await setup(1)
    const commits: string[][] = []
    const real = a.remote.commit.bind(a.remote)
    a.remote.commit = async (ws) => { commits.push(ws.map((w) => w.id)); return real(ws) }
    await a.edit(note('bad', 'y'.repeat(5000)))
    await a.edit({
      goals: { g1: { id: 'g1', title: 'Run', steps: [{ id: 's1', text: 'Shoes', done: true, planId: 't1' }], at: 1, order: 0 } },
      plans: { t1: { id: 't1', kind: 'task', title: 'Shoes', done: true, at: 1, goalId: 'g1', stepId: 's1' } },
    })
    await a.sync()
    expect(rows().map((r) => r.id).sort()).toEqual(['goals~g1', 'plans~t1'])
    for (const c of commits) expect(c.includes('goals~g1')).toBe(c.includes('plans~t1'))
  })

  it('a full batch is at most 500 rows; 1,200 queued rows go up in three', async () => {
    const { ds: [a], rows } = await setup(1)
    const sizes: number[] = []
    const real = a.remote.commit.bind(a.remote)
    a.remote.commit = async (ws) => { sizes.push(ws.length); return real(ws) }
    const p = { notes: {} as Record<string, unknown> }
    for (let i = 0; i < 1200; i++) p.notes[`n${i}`] = { id: `n${i}`, text: `note ${i}`, pinned: false, at: 1, updated: 1 }
    await a.edit(p as never) // one change: one group, but too big for one batch: split by size, never refused
    // a group bigger than a batch has to be split; that is the one place a group is
    expect(sizes.length).toBe(0)
    await a.sync()
    expect(rows().length).toBe(1200)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(500)
  })
})

describe('fetching', () => {
  it('a new device gets everything; later fetches only what changed, by the server\'s clock', async () => {
    const { ds: [a, b] } = await setup(2)
    for (let i = 0; i < 5; i++) await a.edit(note(`n${i}`, `note ${i}`))
    await a.sync()
    await b.sync()
    expect((await b.db.notes.toArray()).length).toBe(5)
    await a.edit(note('n0', 'edited'))
    await a.sync()
    const fetched: (number | null)[] = []
    const real = b.remote.fetch.bind(b.remote)
    b.remote.fetch = async (col, after) => { fetched.push(after); return real(col, after) }
    const pos = b.engine.pos!
    await b.sync()
    expect(fetched[0]).toBe(pos - 10) // from the last server time it saw, less the overlap
    expect((await b.db.notes.get('n0'))?.text).toBe('edited')
  })

  it('a write the server timed just before the last position, seen late, is still fetched (overlap)', async () => {
    const docs: Doc[] = []
    const mk = (k: string, at: number): Doc => ({ id: `notes~${k}`, t: 'notes', k, e: 1, g: 0, x: false, at, u: { text: at }, d: { text: k, pinned: false, at: 1, updated: 1 } })
    const remote: Remote = {
      meta: async () => ({ epoch: 1, v: 1 }), setMeta: async () => {}, commit: async () => {}, get: async () => null, clear: async () => {},
      fetch: async (_c, after) => docs.filter((d) => after == null || d.at > after),
    }
    const a = new Device(new FakeCloud(), 'X')
    devices.push(a)
    const e = new Engine(a.db, remote, { overlap: 60_000 })
    await e.open(); await e.setEpoch(1)
    docs.push(mk('first', 100_000))
    await e.cycle()
    expect(e.pos).toBe(100_000)
    docs.push(mk('late', 99_000)) // committed earlier, visible only now
    await e.cycle()
    expect((await a.db.notes.get('late'))?.text).toBe('late')
  })
})

describe('the epoch and the data format', () => {
  it('once another device replaced the cloud, this device stops and uploads nothing until asked', async () => {
    const { cloud, ds: [a], rows } = await setup(1)
    await a.edit(note('n1', 'one'))
    await a.sync()
    await cloud.as('alice').setMeta({ epoch: 2, v: 1 }) // "Keep this device" elsewhere
    await a.edit(note('n2', 'old change'))
    expect((await a.sync()).state).toBe('replaced')
    expect(rows().length).toBe(1)
    expect(await a.waiting()).toBe(1)
  })
  it('a newer data format in the cloud: this version stops uploading (reload to update)', async () => {
    const { cloud, ds: [a], rows } = await setup(1)
    await cloud.as('alice').setMeta({ epoch: 1, v: 2 })
    await a.edit(note('n1', 'one'))
    expect((await a.sync()).state).toBe('update')
    expect(rows().length).toBe(0)
  })
  it('the device id is never in a backup file', async () => {
    const { ds: [a] } = await setup(1)
    await a.edit(note('n1', 'one'))
    await a.sync()
    const file = JSON.stringify(await makeBackup(a.db))
    expect(file).not.toContain(a.engine.device)
    expect(file).not.toContain('outbox')
  })
})
