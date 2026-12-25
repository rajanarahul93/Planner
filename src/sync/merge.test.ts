import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTaskId, type Patch } from '../store'
import { JOURNAL_JOIN } from './engine'
import { FakeCloud } from './remote'
import { Device } from './testkit'

const DAY = '2026-12-25'
let T = 1_800_000_000_000 // the shared "real" time, moved by tests
const devices: Device[] = []
const setup = async (n = 2, skews: number[] = []) => {
  const cloud = new FakeCloud(() => T)
  await cloud.as('alice').setMeta({ epoch: 1, v: 1 })
  const ds = await Promise.all(Array.from({ length: n }, (_, i) => new Device(cloud, 'ABC'[i], 'alice', 0, () => T + (skews[i] ?? 0)).open()))
  devices.push(...ds)
  return { cloud, ds }
}
afterEach(async () => { await Promise.all(devices.splice(0).map((d) => d.close())) })
const tick = (ms = 1000) => (T += ms)
const syncAll = async (ds: Device[], rounds = 2) => { for (let r = 0; r < rounds; r++) for (const d of ds) { tick(); await d.sync() } }
const habit = (id: string, type: 'count' | 'timer' | 'check') => ({ habits: { [id]: { id, name: id, icon: 'x', color: 'sky', type, target: 8, order: 0, archived: false } } })
const entry = (h: string, value: number) => ({ entries: { [`${h}|${DAY}`]: value ? { id: `${h}|${DAY}`, habitId: h, day: DAY, value } : null } })
const value = async (d: Device, h: string) => (await d.db.entries.get(`${h}|${DAY}`))?.value ?? 0
const add = async (d: Device, h: string, n: number) => d.edit(entry(h, (await value(d, h)) + n))
const same = async (ds: Device[]) => { const [a, ...rest] = await Promise.all(ds.map((d) => d.snapshot())); for (const s of rest) expect(s).toEqual(a) }

describe('counts from two devices add up', () => {
  it('both offline, both add: the total is the sum on both; undo takes back only its own part', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit(habit('w', 'count')); await syncAll([a, b])
    a.offline = b.offline = true
    await add(a, 'w', 3)
    await add(b, 'w', 2)
    a.offline = b.offline = false
    await syncAll([a, b])
    expect([await value(a, 'w'), await value(b, 'w')]).toEqual([5, 5])
    await a.undo() // A's +3
    await syncAll([a, b])
    expect([await value(a, 'w'), await value(b, 'w')]).toEqual([2, 2])
    await same([a, b])
  })
  it('lowering below this device\'s own share works, and the total never shows below zero', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit(habit('w', 'count')); await syncAll([a, b])
    await add(a, 'w', 2); await syncAll([a, b])
    await add(b, 'w', 3); await syncAll([a, b])
    expect(await value(a, 'w')).toBe(5)
    await a.edit(entry('w', 1)) // "correct today's total" to 1 on A: A's share becomes -2
    await syncAll([a, b])
    expect([await value(a, 'w'), await value(b, 'w')]).toEqual([1, 1])
    await a.edit(entry('w', 0)) // to zero
    b.offline = true
    await syncAll([a])
    await b.edit(entry('w', 0)) // and B also to zero, offline, from an older total of 1
    b.offline = false
    await syncAll([a, b])
    expect([await value(a, 'w'), await value(b, 'w')]).toEqual([0, 0])
    await add(b, 'w', 1)
    await syncAll([a, b])
    expect([await value(a, 'w'), await value(b, 'w')]).toEqual([1, 1])
    await same([a, b])
  })
})

describe('running timers', () => {
  it('a timer started on one device and stopped on both counts once', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit(habit('m', 'timer'))
    const start = T
    await a.edit({ timers: { m: start } })
    await syncAll([a, b])
    expect((await b.db.timers.get('m'))?.startedAt).toBe(start)
    a.offline = b.offline = true
    await a.edit({ ...entry('m', 600), timers: { m: null } }) // A stops after 10 min
    await b.edit({ ...entry('m', 660), timers: { m: null } }) // B stops a minute later
    a.offline = b.offline = false
    await syncAll([a, b])
    const v = await value(a, 'm')
    expect([600, 660]).toContain(v) // one session, never 1,260
    expect(await value(b, 'm')).toBe(v)
    expect(await a.db.timers.get('m')).toBeUndefined()
    // a second session adds to it; undoing its stop takes back only that session
    await a.edit({ timers: { m: T } })
    await a.edit({ ...entry('m', v + 300), timers: { m: null } })
    await syncAll([a, b])
    expect(await value(b, 'm')).toBe(v + 300)
    await a.undo()
    await syncAll([a, b])
    expect(await value(b, 'm')).toBe(v)
    expect(await b.db.timers.get('m')).toBeDefined() // the undo restarted it
    await same([a, b])
  })
})

describe('the journal', () => {
  const page = (text: string) => ({ journal: { [DAY]: { day: DAY, text, good: ['', '', ''], updated: T } } })
  it('the same day written on two devices offline keeps both texts, on both', async () => {
    const { ds: [a, b] } = await setup()
    a.offline = b.offline = true
    await a.edit(page('Morning walk in the snow.'))
    await b.edit(page('Dinner with Sam.'))
    a.offline = b.offline = false
    await syncAll([a, b], 3)
    const text = (await a.db.journal.get(DAY))!.text
    expect(text).toContain('Morning walk in the snow.')
    expect(text).toContain('Dinner with Sam.')
    expect(text).toContain(JOURNAL_JOIN.trim())
    expect(text.split(JOURNAL_JOIN).length).toBe(2) // joined once, not again on every sync
    await same([a, b])
  })
  it('edits on one device at a time just move the page forward, nothing doubled', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit(page('One.')); await syncAll([a, b])
    await b.edit(page('One. Two.')); await syncAll([a, b])
    await a.edit(page('One. Two. Three.')); await syncAll([a, b])
    expect((await b.db.journal.get(DAY))!.text).toBe('One. Two. Three.')
    await same([a, b])
  })
})

describe('deletes and undo', () => {
  const note = (text: string) => ({ notes: { n1: { id: 'n1', text, pinned: false, at: 1, updated: 1 } } })
  it('delete against an edit made offline: the delete wins, and the device says an edit was dropped', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit(note('Buy oats')); await syncAll([a, b])
    b.offline = true
    await b.edit(note('Buy oats and milk'))
    await a.edit({ notes: { n1: null } })
    await syncAll([a])
    b.offline = false
    const r = await b.sync()
    expect(r.dropped).toBe(1)
    await syncAll([a, b])
    expect(await a.db.notes.get('n1')).toBeUndefined()
    expect(await b.db.notes.get('n1')).toBeUndefined()
    await same([a, b])
  })
  it('undo of a delete brings it back everywhere; a stale device can never bring back what was deleted', async () => {
    const { ds: [a, b, c] } = await setup(3)
    await a.edit(note('Buy oats')); await syncAll([a, b, c])
    c.offline = true
    await c.edit(note('stale edit'))
    await a.edit({ notes: { n1: null } }); await syncAll([a, b])
    expect(await b.db.notes.get('n1')).toBeUndefined()
    await a.undo(); await syncAll([a, b])
    expect((await b.db.notes.get('n1'))?.text).toBe('Buy oats')
    await b.edit({ notes: { n1: null } }); await syncAll([a, b])
    c.offline = false
    await syncAll([a, b, c], 3)
    for (const d of [a, b, c]) expect(await d.db.notes.get('n1')).toBeUndefined()
    await same([a, b, c])
  })
})

describe('tasks, goals and settings', () => {
  const task = (id: string, extra: object = {}) => ({ id, kind: 'task', title: 'Water plants', day: DAY, repeat: 'daily', at: 1, ...extra })
  const tickRepeat = async (d: Device, id: string) => {
    const p = (await d.db.plans.get(id))!
    const next = nextTaskId(id)
    const patch: Patch = { plans: { [id]: { ...p, done: true, doneAt: T, nextId: p.nextId ?? next } as never } }
    if (!p.nextId) patch.plans![next] = task(next, { day: '2026-12-26' }) as never
    await d.edit(patch)
  }
  it('two devices ticking the same repeating task offline make only one next task', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit({ plans: { r1: task('r1') as never } }); await syncAll([a, b])
    a.offline = b.offline = true
    await tickRepeat(a, 'r1')
    await tickRepeat(b, 'r1')
    a.offline = b.offline = false
    await syncAll([a, b])
    const plans = await a.db.plans.toArray()
    expect(plans.map((p) => p.id).sort()).toEqual(['r1', 'r1:2'])
    await same([a, b])
  })
  it('deleting the next task ends the series: it is not made again', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit({ plans: { r1: task('r1') as never } }); await syncAll([a, b])
    await tickRepeat(a, 'r1'); await syncAll([a, b])
    await b.edit({ plans: { 'r1:2': null } }); await syncAll([a, b])
    await tickRepeat(a, 'r1') // ticking again (already done, has a next id): nothing new
    await syncAll([a, b])
    expect((await a.db.plans.toArray()).map((p) => p.id)).toEqual(['r1'])
    await same([a, b])
  })
  it('due date, order and title edited on different devices all survive', async () => {
    const { ds: [a, b] } = await setup()
    await a.edit({ plans: { t1: task('t1', { repeat: undefined }) as never } }); await syncAll([a, b])
    const p = (await a.db.plans.get('t1'))!
    a.offline = b.offline = true
    await a.edit({ plans: { t1: { ...p, order: 3 } } })
    await b.edit({ plans: { t1: { ...p, day: '2026-12-31', title: 'Water the fern' } } })
    a.offline = b.offline = false
    await syncAll([a, b])
    expect(await a.db.plans.get('t1')).toMatchObject({ order: 3, day: '2026-12-31', title: 'Water the fern' })
    await same([a, b])
  })
  it('goal steps ticked on two devices both stay ticked, and a goal task stays in step', async () => {
    const { ds: [a, b] } = await setup()
    const g = { id: 'g1', title: 'Run 5k', steps: [{ id: 's1', text: 'Shoes', done: false }, { id: 's2', text: '1k', done: false }], at: 1, order: 0 }
    await a.edit({ goals: { g1: g } }); await syncAll([a, b])
    a.offline = b.offline = true
    await a.edit({ goals: { g1: { ...g, steps: [{ ...g.steps[0], done: true }, g.steps[1]] } } })
    await b.edit({ goals: { g1: { ...g, steps: [g.steps[0], { ...g.steps[1], done: true }] } } })
    a.offline = b.offline = false
    await syncAll([a, b])
    expect((await a.db.goals.get('g1'))!.steps.map((s) => s.done)).toEqual([true, true])
    await same([a, b])
  })
  it('the name and time of day sync; reduce motion and the last backup stay on each device', async () => {
    const { ds: [a, b] } = await setup()
    await b.db.settings.put({ key: 'settings', value: { name: '', time: 'auto', motion: 'reduce', lastBackup: 5 } })
    await a.db.transaction('rw', [a.db.settings, a.db.outbox, a.db.syncmeta, a.db.syncstate], async () => {
      await a.db.settings.put({ key: 'settings', value: { name: 'Sam', time: 'dusk', motion: 'system' } })
      await a.engine.hook().settings({ name: 'Sam', time: 'dusk' }, { name: '', time: 'auto' })
    })
    await syncAll([a, b])
    expect((await b.db.settings.get('settings'))!.value).toEqual({ name: 'Sam', time: 'dusk', motion: 'reduce', lastBackup: 5 })
  })
})

describe('a device back after months', () => {
  it('its old edit loses to a newer one made meanwhile, but its edit to another field still lands', async () => {
    const day = 86_400_000
    const { ds: [a, c] } = await setup(2, [0, -3_600_000]) // C's clock runs an hour slow; it measures that and corrects
    const p = { id: 't1', kind: 'task', title: 'Old title', at: 1 }
    await a.edit({ plans: { t1: p as never } }); await syncAll([a, c])
    c.offline = true
    await c.edit({ plans: { t1: { ...p, title: 'C title (90 days old)' } as never } })
    tick(90 * day)
    await a.edit({ plans: { t1: { ...p, title: 'A title (today)' } as never } }); await syncAll([a])
    await c.edit({ plans: { t1: { ...(await c.db.plans.get('t1'))!, order: 7 } } }) // and a fresh edit on C, today
    c.offline = false
    await syncAll([a, c])
    expect(await a.db.plans.get('t1')).toMatchObject({ title: 'A title (today)', order: 7 })
    await same([a, c])
  })
})
