import type { HearthDB } from '../db'
import type { Settings } from '../store'
import { LIMITS } from '../sync/limits'

// One file with everything: every table, photos as base64, and the name and time of day.
// Device-only things (reduce motion, when you last backed up) stay on the device.

export const BACKUP_APP = 'hearthbloom'
export const BACKUP_FORMAT = 1
export const BACKUP_MAX_BYTES = 300 * 1024 * 1024

/** Each table and the field that names a row. */
export const BACKUP_TABLES = {
  habits: 'id', entries: 'id', timers: 'habitId', sleep: 'day', moods: 'day', books: 'id', expenses: 'id', vision: 'id',
  photos: 'id', prefs: 'key', plans: 'id', notes: 'id', journal: 'day', goals: 'id', resets: 'week',
} as const
export type BackupTable = keyof typeof BACKUP_TABLES
type Row = Record<string, unknown>

export interface Backup {
  app: typeof BACKUP_APP
  format: number
  exported: string
  settings: Partial<Pick<Settings, 'name' | 'time'>>
  /** Photos carry `type` and base64 `data` in place of their blob. */
  tables: Partial<Record<BackupTable, Row[]>>
}

const toBase64 = async (b: Blob) => {
  const u = new Uint8Array(await b.arrayBuffer())
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (data: string, type: string) => {
  const s = atob(data)
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return new Blob([u], { type })
}

/** Read everything from the database, in one read so the copy is consistent. */
export async function makeBackup(db: HearthDB, now = new Date()): Promise<Backup> {
  const names = Object.keys(BACKUP_TABLES) as BackupTable[]
  const [settings, ...lists] = await db.transaction('r', [db.settings, ...names.map((t) => db.table(t))], () =>
    Promise.all([db.settings.get('settings'), ...names.map((t) => db.table(t).toArray() as Promise<Row[]>)]))
  const tables: Backup['tables'] = {}
  for (const [i, t] of names.entries()) {
    tables[t] = t === 'photos'
      ? await Promise.all(lists[i].map(async ({ blob, ...p }) => ({ ...p, type: (blob as Blob).type || 'image/jpeg', data: await toBase64(blob as Blob) })))
      : lists[i]
  }
  const s = (settings?.value ?? {}) as Partial<Settings>
  return { app: BACKUP_APP, format: BACKUP_FORMAT, exported: now.toISOString(), settings: { name: s.name ?? '', time: s.time ?? 'auto' }, tables }
}

export const backupName = (now = new Date()) =>
  `hearthbloom-backup-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`

/* ---------------- reading a backup back ---------------- */

export const LABEL: Record<BackupTable, [string, string]> = {
  habits: ['habit', 'habits'], entries: ['habit log', 'habit logs'], timers: ['running timer', 'running timers'], sleep: ['night of sleep', 'nights of sleep'],
  moods: ['mood', 'moods'], books: ['book', 'books'], expenses: ['expense', 'expenses'], vision: ['polaroid', 'polaroids'], photos: ['photo', 'photos'],
  prefs: ['setting', 'settings'], plans: ['event or task', 'events and tasks'], notes: ['note', 'notes'], journal: ['journal page', 'journal pages'],
  goals: ['goal', 'goals'], resets: ['weekly reset', 'weekly resets'],
}
const DAY = /^\d{4}-\d{2}-\d{2}$/
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown, max = 100_000) => typeof v === 'string' && v.length <= max

/** What must hold for each kind of row, beyond its key (undefined = fine, else what's wrong, in plain words). */
const CHECK: Partial<Record<BackupTable, (r: Row) => string | undefined>> = {
  habits: (r) => !isStr(r.name, 200) ? 'it has no name' : !['check', 'count', 'timer'].includes(r.type as string) ? 'its kind is unknown'
    : !isNum(r.target) || (r.target as number) <= 0 ? "its target isn't a positive number" : !isNum(r.order) ? 'its position is missing' : undefined,
  entries: (r) => !isStr(r.habitId, 200) ? 'it belongs to no habit' : !DAY.test(String(r.day)) ? "its date isn't a date" : !isNum(r.value) || (r.value as number) < 0 ? "its amount isn't a number" : undefined,
  timers: (r) => !isNum(r.startedAt) ? 'its start time is missing' : undefined,
  sleep: (r) => !DAY.test(String(r.day)) || !isNum(r.minutes) ? "its hours aren't a number" : undefined,
  moods: (r) => !DAY.test(String(r.day)) || ![1, 2, 3, 4, 5].includes(r.mood as number) ? "its mood isn't 1 to 5" : undefined,
  books: (r) => !isStr(r.title, 500) || !isNum(r.pages) || !isNum(r.page) ? 'its title or pages are missing' : undefined,
  expenses: (r) => !isNum(r.amount) || !DAY.test(String(r.day)) ? 'its amount or date is missing' : undefined,
  journal: (r) => !DAY.test(String(r.day)) || typeof r.text !== 'string' ? 'its text is missing' : undefined,
  photos: (r) => !/^image\/(jpeg|png|webp)$/.test(String(r.type)) ? "it isn't a JPEG, PNG or WebP image" : !isStr(r.data, 60_000_000) || (r.data as string).length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(r.data as string) ? 'its picture data is damaged' : undefined,
}

/** Nothing longer than the cloud accepts (src/sync/limits.ts), so every row that comes in can sync. */
const tooLong = (t: BackupTable, r: Row): string | undefined => {
  if (t === 'prefs') return Array.isArray(r.value) && r.value.length > LIMITS.prefs.chips ? `it lists more than ${LIMITS.prefs.chips} items`
    : typeof r.value === 'string' && r.value.length > LIMITS.key ? `it is longer than ${LIMITS.key} characters` : undefined
  for (const [f, max] of Object.entries((LIMITS as unknown as Record<string, Record<string, number>>)[t] ?? {})) {
    const v = r[f]
    if (typeof v === 'string' && v.length > max) return `its ${f === 'text' ? 'text' : f} is longer than ${max.toLocaleString('en')} characters`
    if (Array.isArray(v) && v.length > max) return `it has more than ${max} ${f}`
  }
}

export type Parsed =
  | { ok: true; backup: Backup; counts: { table: BackupTable; n: number; label: string }[]; exported: Date }
  | { ok: false; error: string }

const DAMAGED = 'It may be damaged or cut short. Try exporting it again.'

/** Check a backup file's text. Nothing is changed; this only reads it and says what's inside, or what's wrong. */
export function parseBackup(text: string): Parsed {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return { ok: false, error: `This file can't be read as a Hearthbloom backup. ${DAMAGED}` } }
  const b = raw as Partial<Backup> | null
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP) return { ok: false, error: "This isn't a Hearthbloom backup file." }
  const format = typeof b.format === 'number' && Number.isFinite(b.format) ? b.format : NaN
  if (!(format >= 1 && format <= BACKUP_FORMAT)) return { ok: false, error: 'This backup was made by a newer version of Hearthbloom. Reload the page to update, then try again.' }
  if (!b.tables || typeof b.tables !== 'object' || Array.isArray(b.tables)) return { ok: false, error: `This backup has no data in it. ${DAMAGED}` }
  const tables: Backup['tables'] = {}
  for (const [t, key] of Object.entries(BACKUP_TABLES) as [BackupTable, string][]) {
    const rows = (b.tables as Record<string, unknown>)[t]
    if (rows == null) continue
    const [one, many] = LABEL[t]
    if (!Array.isArray(rows)) return { ok: false, error: `The ${many} in this backup aren't a list. ${DAMAGED}` }
    const seen = new Set<string>()
    for (const [i, r] of rows.entries()) {
      const where = `${one} ${i + 1}`
      if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, error: `The backup's ${where} isn't readable. ${DAMAGED}` }
      const id = (r as Row)[key]
      if (!isStr(id, 200) || !(id as string)) return { ok: false, error: `The backup's ${where} has no name or date. ${DAMAGED}` }
      if (seen.has(id as string)) return { ok: false, error: `The backup lists ${where} twice. ${DAMAGED}` }
      seen.add(id as string)
      const bad = CHECK[t]?.(r as Row) ?? tooLong(t, r as Row)
      if (bad) return { ok: false, error: `The backup's ${where} looks wrong: ${bad}. ${DAMAGED}` }
    }
    tables[t] = rows as Row[]
  }
  const exported = new Date(typeof b.exported === 'string' ? b.exported : NaN)
  const s = (b.settings ?? {}) as Backup['settings']
  const settings: Backup['settings'] = {}
  if (isStr(s.name, 40)) settings.name = s.name
  if (['auto', 'dawn', 'day', 'dusk', 'night'].includes(s.time as string)) settings.time = s.time
  const counts = (Object.keys(tables) as BackupTable[]).filter((t) => t !== 'prefs' && tables[t]!.length)
    .map((t) => ({ table: t, n: tables[t]!.length, label: LABEL[t][tables[t]!.length === 1 ? 0 : 1] }))
  return { ok: true, backup: { app: BACKUP_APP, format, exported: b.exported ?? '', settings, tables }, counts, exported }
}

/** Rows ready for the database: photos get their blobs back. */
export const rowsOf = (b: Backup, t: BackupTable): Row[] =>
  (b.tables[t] ?? []).map((r) => {
    if (t !== 'photos') return r
    const { data, type, ...p } = r as Row & { data: string; type: string }
    return { ...p, blob: fromBase64(data, type) }
  })
