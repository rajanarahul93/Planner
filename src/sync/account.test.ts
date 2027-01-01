import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { HearthDB } from '../db'
import { STARTER_HABITS, type Habit } from '../lib/habits'
import { choose, copyToDevice, firstLook, replaceCloud, useCloud } from './account'
import { FakeCloud } from './remote'
import { Device } from './testkit'

const DAY = '2026-12-25'
const open: { close(): unknown }[] = []
afterEach(async () => { for (const d of open.splice(0)) await d.close() })

/** A signed-out device: its own database with the starter habits, as the app seeds it. */
async function deviceDb(extra?: (db: HearthDB, habits: Habit[]) => Promise<void>) {
  const db = new HearthDB(`device-${Math.random().toString(36).slice(2)}`)
  const habits = STARTER_HABITS.map((h, i) => ({ ...h, id: crypto.randomUUID(), order: i }))
  await db.habits.bulkPut(habits)
  await db.settings.put({ key: 'settings', value: { name: 'Sam', time: 'auto', motion: 'reduce' } })
  await extra?.(db, habits)
  open.push({ close: () => { db.close(); return db.delete() } })
  return db
}
const water = (hs: Habit[]) => hs.find((h) => h.role === 'water')!
const account = (cloud: FakeCloud, name: string) => { const d = new Device(cloud, name); open.push(d); return d }

describe('the first sign-in on a device', () => {
  it('an empty account: this device uploads, nothing to ask', async () => {
    const cloud = new FakeCloud()
    const dev = await deviceDb(async (db, hs) => { await db.entries.put({ id: `${water(hs).id}|${DAY}`, habitId: water(hs).id, day: DAY, value: 3 }) })
    const a = account(cloud, 'A'); await a.engine.open()
    const look = await firstLook(a.engine, dev)
    expect(look.ask).toBe(false)
    expect((await choose(a.engine, dev, 'merge')).state).toBe('idle')
    expect(cloud.store('alice').meta).toMatchObject({ epoch: 1, v: 1 })
    const b = account(cloud, 'B'); await b.open()
    await b.sync()
    expect((await b.db.habits.toArray()).length).toBe(5)
    expect((await b.db.entries.toArray())[0].value).toBe(3)
    expect((await b.db.settings.get('settings'))?.value).toMatchObject({ name: 'Sam' })
  })

  it('a fresh device joining an account with data: just the account, nothing to ask, no starter habits added', async () => {
    const cloud = new FakeCloud()
    const first = await deviceDb(async (db) => { await db.notes.put({ id: 'n1', text: 'hello', pinned: false, at: 1, updated: 1 }) })
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, first); await choose(a.engine, first, 'merge')
    const fresh = await deviceDb()
    const b = account(cloud, 'B'); await b.engine.open()
    const look = await firstLook(b.engine, fresh)
    expect(look.ask).toBe(false)
    await choose(b.engine, fresh, look.choice!)
    expect((await b.db.habits.toArray()).length).toBe(5)
    expect((await b.db.notes.toArray()).map((n) => n.text)).toEqual(['hello'])
  })

  it('a fresh device on an account with no planner yet, new or emptied: its starter habits go up', async () => {
    for (const emptied of [false, true]) {
      const cloud = new FakeCloud()
      if (emptied) await cloud.as('alice').setMeta({ epoch: 2, v: 1 })
      const fresh = await deviceDb()
      const a = account(cloud, `A${emptied}`); await a.engine.open()
      const look = await firstLook(a.engine, fresh)
      expect(look.ask).toBe(false)
      await choose(a.engine, fresh, look.choice!)
      expect((await a.db.habits.toArray()).length).toBe(5)
      expect([...cloud.store('alice').rows.keys()].filter((k) => k.startsWith('habits~')).length).toBe(5)
    }
  })

  it('merge: starter habits are matched by role, their logs add up, a journal page keeps both texts, the rest is kept from both', async () => {
    const cloud = new FakeCloud()
    const one = await deviceDb(async (db, hs) => {
      await db.entries.put({ id: `${water(hs).id}|${DAY}`, habitId: water(hs).id, day: DAY, value: 3 })
      await db.journal.put({ day: DAY, text: 'Snow in the morning.', good: ['', '', ''], updated: 1 })
      await db.notes.put({ id: 'n1', text: 'from phone', pinned: false, at: 1, updated: 1 })
    })
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, one); await choose(a.engine, one, 'merge')

    const two = await deviceDb(async (db, hs) => {
      await db.entries.put({ id: `${water(hs).id}|${DAY}`, habitId: water(hs).id, day: DAY, value: 2 })
      await db.journal.put({ day: DAY, text: 'Dinner with Ana.', good: ['', '', ''], updated: 2 })
      await db.notes.put({ id: 'n2', text: 'from laptop', pinned: false, at: 1, updated: 1 })
      await db.habits.put({ id: 'own', name: 'Piano', icon: 'x', color: 'sky', type: 'check', target: 1, order: 9, archived: false })
    })
    const b = account(cloud, 'B'); await b.engine.open()
    const look = await firstLook(b.engine, two)
    expect(look.ask).toBe(true)
    expect(look.cloud!.find((c) => c.table === 'notes')?.n).toBe(1)
    await choose(b.engine, two, 'merge')
    await a.sync()
    for (const d of [a, b]) {
      const habits = await d.db.habits.toArray()
      expect(habits.length).toBe(6) // 5 shared starters + Piano, no doubles
      const w = habits.find((h) => h.role === 'water')!
      expect((await d.db.entries.get(`${w.id}|${DAY}`))?.value).toBe(5)
      const page = (await d.db.journal.get(DAY))!.text
      expect(page).toContain('Snow in the morning.'); expect(page).toContain('Dinner with Ana.')
      expect((await d.db.notes.toArray()).map((n) => n.text).sort()).toEqual(['from laptop', 'from phone'])
    }
  })

  it('merge where every habit on the device matches one in the account: only the logs come across', async () => {
    const cloud = new FakeCloud()
    const one = await deviceDb(async (db, hs) => { await db.entries.put({ id: `${water(hs).id}|${DAY}`, habitId: water(hs).id, day: DAY, value: 1 }) })
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, one); await choose(a.engine, one, 'merge')
    const two = await deviceDb(async (db, hs) => { await db.entries.put({ id: `${water(hs).id}|${DAY}`, habitId: water(hs).id, day: DAY, value: 2 }) })
    const b = account(cloud, 'B'); await b.engine.open()
    expect((await firstLook(b.engine, two)).ask).toBe(true)
    expect((await choose(b.engine, two, 'merge')).state).toBe('idle')
    await a.sync()
    const w = (await a.db.habits.toArray()).find((h) => h.role === 'water')!
    expect((await a.db.entries.get(`${w.id}|${DAY}`))?.value).toBe(3)
    expect((await b.db.habits.toArray()).length).toBe(5)
  })

  it('keep this device: the cloud is replaced, and the other device stops and asks before uploading anything', async () => {
    const cloud = new FakeCloud()
    const one = await deviceDb(async (db) => { await db.notes.put({ id: 'n1', text: 'phone note', pinned: false, at: 1, updated: 1 }) })
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, one); await choose(a.engine, one, 'merge')
    const two = await deviceDb(async (db) => { await db.notes.put({ id: 'n2', text: 'laptop note', pinned: false, at: 1, updated: 1 }) })
    const b = account(cloud, 'B'); await b.engine.open()
    await firstLook(b.engine, two)
    await choose(b.engine, two, 'device')
    expect(cloud.store('alice').meta?.epoch).toBe(2)
    expect([...cloud.store('alice').rows.values()].filter((r) => r.t === 'notes').map((r) => r.d.text)).toEqual(['laptop note'])
    // A edits, then finds it was replaced: nothing of A's goes up
    await a.edit({ notes: { n1: { id: 'n1', text: 'phone edit', pinned: false, at: 1, updated: 2 } } })
    expect((await a.sync()).state).toBe('replaced')
    expect([...cloud.store('alice').rows.values()].some((r) => r.d.text === 'phone edit')).toBe(false)
    // A chooses the cloud's data
    expect((await useCloud(a.engine)).state).toBe('idle')
    expect((await a.db.notes.toArray()).map((n) => n.text)).toEqual(['laptop note'])
    expect(await a.waiting()).toBe(0)
  })

  it('keep the cloud: the account is used as it is and this device keeps its own data for when it signs out', async () => {
    const cloud = new FakeCloud()
    const one = await deviceDb(async (db) => { await db.notes.put({ id: 'n1', text: 'phone', pinned: false, at: 1, updated: 1 }) })
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, one); await choose(a.engine, one, 'merge')
    const two = await deviceDb(async (db) => { await db.notes.put({ id: 'n2', text: 'laptop', pinned: false, at: 1, updated: 1 }) })
    const b = account(cloud, 'B'); await b.engine.open()
    await firstLook(b.engine, two); await choose(b.engine, two, 'cloud')
    expect((await b.db.notes.toArray()).map((n) => n.text)).toEqual(['phone'])
    expect((await two.notes.toArray()).map((n) => n.text)).toEqual(['laptop'])
    // this device's own settings came along; the shared name is the account's
    await two.settings.put({ key: 'settings', value: { name: 'Lee', time: 'auto', motion: 'reduce', asked: true } })
    await (await import('./account')).carrySettings(two, b.db)
    expect((await b.db.settings.get('settings'))?.value).toEqual({ name: 'Sam', time: 'auto', motion: 'reduce', asked: true })
    expect([...cloud.store('alice').rows.values()].some((r) => r.d.text === 'laptop')).toBe(false)
  })

  it('importing a backup while signed in replaces the cloud too (raised epoch), counts start again from the import', async () => {
    const cloud = new FakeCloud()
    const one = await deviceDb()
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, one); await choose(a.engine, one, 'merge')
    const w = (await a.db.habits.toArray()).find((h) => h.role === 'water')!
    await a.edit({ entries: { [`${w.id}|${DAY}`]: { id: `${w.id}|${DAY}`, habitId: w.id, day: DAY, value: 4 } } })
    await a.sync()
    // the import put 7 in its place (as the store's restore does), then the cloud is replaced
    await a.edit({ entries: { [`${w.id}|${DAY}`]: { id: `${w.id}|${DAY}`, habitId: w.id, day: DAY, value: 7 } } })
    await replaceCloud(a.engine)
    await a.sync()
    expect(cloud.store('alice').meta?.epoch).toBe(2)
    const b = account(cloud, 'B'); await b.open(2)
    await b.sync()
    expect((await b.db.entries.get(`${w.id}|${DAY}`))?.value).toBe(7)
  })

  it('signing out with "keep a copy" puts the account\'s data in the device\'s own database, keeping its device-only settings', async () => {
    const cloud = new FakeCloud()
    const dev = await deviceDb()
    const a = account(cloud, 'A'); await a.engine.open()
    await firstLook(a.engine, dev); await choose(a.engine, dev, 'merge')
    await a.edit({ notes: { n9: { id: 'n9', text: 'made while signed in', pinned: false, at: 1, updated: 1 } } })
    await copyToDevice(a.db, dev)
    expect((await dev.notes.toArray()).map((n) => n.text)).toEqual(['made while signed in'])
    expect((await dev.settings.get('settings'))?.value).toMatchObject({ name: 'Sam', motion: 'reduce' })
  })
})
