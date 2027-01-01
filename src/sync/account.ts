// An account on this device: the first sign-in choice, replacing the cloud, signing out. No Firebase here,
// so the app can use it (and tests can run it) without loading the cloud code.
import { AccountDB, HearthDB } from '../db'
import type { Entry, Habit } from '../lib/habits'
import { LABEL, type BackupTable } from '../lib/backup'
import type { Patch, Settings } from '../store'
import { Engine, FORMAT, JOURNAL_JOIN } from './engine'
import { SHARED_SETTINGS, SYNC_TABLES } from './model'
import type { Remote } from './remote'

type Rows = Record<string, Record<string, unknown>>
// photos too: they upload as their smaller copy
const DATA = [...(Object.keys(SYNC_TABLES) as string[]).filter((t) => t !== 'settings'), 'photos']
const keyOf = (t: string) => (t === 'photos' ? 'id' : SYNC_TABLES[t as keyof typeof SYNC_TABLES])

/** Every synced row of a database, by table and key (timers as their start time, as the app keeps them). */
export async function rowsOf(db: HearthDB): Promise<Rows> {
  const out: Rows = {}
  for (const t of DATA) {
    const rows = (await db.table(t).toArray()) as Record<string, unknown>[]
    out[t] = Object.fromEntries(rows.map((r) => [r[keyOf(t)] as string, t === 'timers' ? r.startedAt : r]))
  }
  return out
}

/** What a database holds, in plain words, for the choice screen. */
export async function summary(db: HearthDB) {
  const rows = await rowsOf(db)
  return (Object.keys(rows) as BackupTable[]).filter((t) => t !== 'prefs' && Object.keys(rows[t]).length)
    .map((t) => { const n = Object.keys(rows[t]).length; return { table: t, n, label: LABEL[t][n === 1 ? 0 : 1] } })
}

/** Nothing but the untouched starter habits: a fresh device, nothing to merge. */
export async function isFresh(db: HearthDB) {
  const rows = await rowsOf(db)
  return Object.entries(rows).every(([t, r]) => t === 'habits' || !Object.keys(r).length)
    && Object.values(rows.habits as Record<string, Habit>).every((h) => h.role || h.name === 'Stretch')
}

/** Save rows into the account as this device's own new changes (queued for upload), in one step. */
async function write(engine: Engine, p: Patch, before: Patch = {}) {
  const db = engine.db
  // habits too: recording a habit log reads its habit, to know whether it counts
  const tables = [...new Set([...Object.keys(p), 'habits', 'outbox', 'syncmeta', 'syncstate'])].map((t) => db.table(t))
  await db.transaction('rw', tables, async () => {
    for (const [t, rows] of Object.entries(p) as [string, Record<string, unknown>][]) {
      for (const [k, v] of Object.entries(rows)) {
        if (v == null) await db.table(t).delete(k)
        else await db.table(t).put(t === 'timers' ? { habitId: k, startedAt: v } : v)
      }
    }
    await engine.record(p, before)
  })
}
async function writeSettings(engine: Engine, from: HearthDB) {
  const s = ((await from.settings.get('settings'))?.value ?? {}) as { name?: string; time?: Settings['time'] }
  const db = engine.db
  await db.transaction('rw', [db.settings, db.outbox, db.syncmeta, db.syncstate], async () => {
    const cur = ((await db.settings.get('settings'))?.value ?? {}) as Record<string, unknown>
    await db.settings.put({ key: 'settings', value: { ...cur, name: s.name ?? '', time: s.time ?? 'auto' } })
    await engine.hook().settings({ name: s.name ?? '', time: s.time ?? 'auto' }, { name: '', time: 'auto' })
  })
}

/** Upload every row of `from` as new: a running timer apart, so its session stays its own. */
async function upload(engine: Engine, from: Rows, settingsFrom?: HearthDB) {
  const { timers, ...rest } = from
  await write(engine, rest as Patch)
  if (timers && Object.keys(timers).length) await write(engine, { timers } as Patch)
  if (settingsFrom) await writeSettings(engine, settingsFrom)
}

/** Forget everything the account database knew of the cloud (and, with `rows`, its rows too). */
async function forget(engine: Engine, rows: boolean) {
  const db = engine.db
  await db.transaction('rw', db.tables, async () => {
    await Promise.all([db.outbox.clear(), db.syncmeta.clear()])
    if (rows) await Promise.all(DATA.map((t) => db.table(t).clear())) // settings stay: the cloud's name and time arrive over them
    await db.syncstate.bulkPut([{ key: 'pos', value: null }, { key: 'ppos', value: null }, { key: 'dropped', value: 0 }])
  })
  engine.pos = null
  engine.ppos = null
  engine.dropped = 0
}

/**
 * The device's data merged into what the account already has. Habits are matched by their role (or, without
 * one, by name and kind), so two "Drink water" habits become one and their logs add up. Rows on both sides:
 * counts add up, a journal page keeps both texts, anything else keeps the cloud's.
 */
async function mergeIn(engine: Engine, device: Rows, deviceDb: HearthDB) {
  const cloud = await rowsOf(engine.db)
  // a habit without a role (Stretch, or one you made on both) matches by name and kind
  const same = (h: Habit) => h.role ?? `${h.type}:${h.name.trim().toLowerCase()}`
  const match = new Map(Object.values(cloud.habits as Record<string, Habit>).filter((h) => !h.archived).map((h) => [same(h), h.id]))
  const rename = new Map<string, string>()
  for (const h of Object.values(device.habits as Record<string, Habit>)) {
    const to = h.archived ? undefined : match.get(same(h))
    if (to && to !== h.id) rename.set(h.id, to)
  }
  const p: Rows = {}, before: Rows = {}
  for (const [t, rows] of Object.entries(device)) {
    for (const [k0, row0] of Object.entries(rows)) {
      let k = k0, row = row0 as Record<string, unknown>
      if (t === 'habits' && rename.has(k)) continue // the account's own copy stays
      if (t === 'timers' && rename.has(k)) k = rename.get(k)!
      if (t === 'entries') {
        const e = row as unknown as Entry
        const hid = rename.get(e.habitId) ?? e.habitId
        k = `${hid}|${e.day}`
        row = { ...e, id: k, habitId: hid }
      }
      if (t === 'plans' || t === 'goals' || t === 'vision') row = relink(row, rename)
      const there = cloud[t]?.[k] as Record<string, unknown> | number | undefined
      if (there != null) {
        if (t === 'entries') {
          const habit = (cloud.habits[(row as unknown as Entry).habitId] ?? device.habits[(row as unknown as Entry).habitId]) as Habit | undefined
          if (habit?.type === 'check') continue
          ;(before[t] ??= {})[k] = there
          row = { ...(there as object), value: (there as unknown as Entry).value + (row as unknown as Entry).value }
        } else if (t === 'journal') {
          const a = (there as { text?: string }).text ?? '', b = (row as { text?: string }).text ?? ''
          if (a === b || !b.trim()) continue
          ;(before[t] ??= {})[k] = there
          row = { ...(there as object), text: a.trim() ? `${a}${JOURNAL_JOIN}${b}` : b }
        } else continue
      }
      ;(p[t] ??= {})[k] = t === 'timers' ? row0 : row
    }
  }
  const { timers, ...rest } = p
  await write(engine, rest as Patch, before as Patch)
  if (timers) await write(engine, { timers } as Patch)
  if (!(await engine.db.settings.get('settings'))) await writeSettings(engine, deviceDb)
}
const relink = (row: Record<string, unknown>, rename: Map<string, string>) =>
  typeof row.habitId === 'string' && rename.has(row.habitId) ? { ...row, habitId: rename.get(row.habitId) } : row

/** This device's own settings (the welcome answered, motion, last backup) go with it into the account's database. */
export async function carrySettings(from: HearthDB, to: HearthDB) {
  const mine = ((await from.settings.get('settings'))?.value ?? {}) as Record<string, unknown>
  await to.transaction('rw', to.settings, async () => {
    const there = ((await to.settings.get('settings'))?.value ?? {}) as Record<string, unknown>
    const shared = Object.fromEntries(SHARED_SETTINGS.filter((k) => k in there).map((k) => [k, there[k]]))
    await to.settings.put({ key: 'settings', value: { ...mine, ...shared } })
  })
}

export type FirstChoice = 'merge' | 'device' | 'cloud'

/** What the first sign-in on this device needs to ask, once the account's cloud data is fetched. */
export async function firstLook(engine: Engine, deviceDb: HearthDB) {
  const meta = await engine.remote.meta()
  if (meta && meta.v > FORMAT) return { ask: false as const, meta, update: true }
  if (meta) {
    await engine.setEpoch(meta.epoch)
    await engine.cycle() // fetch the account into its database (nothing is queued yet)
  }
  const cloudEmpty = !meta || !(await summary(engine.db)).length
  const fresh = await isFresh(deviceDb)
  // with nothing to ask: a fresh device takes the account's planner, but only if there is one to take
  const choice: FirstChoice = fresh && !cloudEmpty ? 'cloud' : 'merge'
  return { ask: !cloudEmpty && !fresh, choice, meta, update: false, cloud: await summary(engine.db), device: await summary(deviceDb), fresh, cloudEmpty }
}

/**
 * Carry out the first sign-in choice. `merge`: both together. `device`: this device's data replaces the
 * cloud (other devices stop and ask). `cloud`: the account as it is; this device's own data stays where it
 * was, for when you sign out.
 */
export async function choose(engine: Engine, deviceDb: HearthDB, choice: FirstChoice) {
  const meta = await engine.remote.meta()
  if (!meta) {
    await engine.remote.setMeta({ epoch: 1, v: FORMAT })
    await engine.setEpoch(1)
    if (!(await isFresh(deviceDb)) || choice !== 'cloud') await upload(engine, await rowsOf(deviceDb), deviceDb)
  } else if (choice === 'device') {
    await replaceCloud(engine, await rowsOf(deviceDb), deviceDb)
  } else if (choice === 'merge') {
    await mergeIn(engine, await rowsOf(deviceDb), deviceDb)
  }
  const r = await engine.cycle()
  await carrySettings(deviceDb, engine.db)
  return r
}

/**
 * This account's data on this device becomes the cloud's: raise the epoch (other devices then stop and ask
 * before uploading anything), empty the cloud, upload everything. For "Keep this device" and for importing
 * a backup while signed in. `rows` defaults to what the account database holds now.
 */
export async function replaceCloud(engine: Engine, rows?: Rows, settingsFrom?: HearthDB) {
  const meta = await engine.remote.meta()
  const epoch = (meta?.epoch ?? 0) + 1
  await engine.remote.setMeta({ epoch, v: Math.max(FORMAT, meta?.v ?? 0) })
  await engine.setEpoch(epoch)
  const data = rows ?? (await rowsOf(engine.db))
  await forget(engine, !!rows)
  await engine.remote.clear('rows')
  await engine.remote.clear('photos')
  await upload(engine, data, settingsFrom ?? engine.db)
}

/** "Delete my cloud data": raise the epoch (other devices stop and ask), then empty the cloud. meta/state stays. */
export async function deleteCloud(engine: Engine) {
  const meta = await engine.remote.meta()
  await engine.remote.setMeta({ epoch: (meta?.epoch ?? 0) + 1, v: Math.max(FORMAT, meta?.v ?? 0) })
  await engine.remote.clear('rows')
  await engine.remote.clear('photos')
}

/** After another device replaced the cloud: take the cloud's data in place of this device's. */
export async function useCloud(engine: Engine) {
  const meta = await engine.remote.meta()
  await forget(engine, true)
  await engine.setEpoch(meta?.epoch ?? 0)
  return engine.cycle()
}

/** Copy an account's data into the device's own database (replacing what it held), for "keep a copy" on sign-out. */
export async function copyToDevice(account: AccountDB, device: HearthDB) {
  const rows = await rowsOf(account)
  const settings = (await account.settings.get('settings'))?.value as Record<string, unknown> | undefined
  const tables = [...DATA, 'settings'].map((t) => device.table(t))
  await device.transaction('rw', tables, async () => {
    for (const [t, r] of Object.entries(rows)) {
      await device.table(t).clear()
      await device.table(t).bulkPut(Object.entries(r).map(([k, v]) => (t === 'timers' ? { habitId: k, startedAt: v } : v)))
    }
    const mine = (await device.settings.get('settings'))?.value as Record<string, unknown> | undefined
    await device.settings.put({ key: 'settings', value: { ...mine, name: settings?.name ?? '', time: settings?.time ?? 'auto' } })
  })
}

export type { Remote }
