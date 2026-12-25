import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from './db'
import { dayKey } from './lib/day'
import { makeBackup, parseBackup } from './lib/backup'
import { useStore } from './store'

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))
const S = () => useStore.getState()
const today = dayKey()

beforeAll(() => S().load())

describe('backup', () => {
  it('exports everything (photo included), and a restore replaces this device as one undo step', async () => {
    // a device with some life on it
    S().setSettings({ name: 'Asha', time: 'dusk' })
    const water = S().habits.find((h) => h.role === 'water')!
    S().tap(water.id)
    S().saveNote({ text: 'Buy oats' })
    await S().saveVision({ title: 'Lisbon', step: 'Book flights', progress: 20, art: 'sunset' }, { blob: new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' }), w: 10, h: 8 })
    await settle()
    const text = JSON.stringify(await makeBackup(db))

    const parsed = parseBackup(text)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.counts.find((c) => c.table === 'habits')?.n).toBe(S().habits.length)
    expect(parsed.counts.find((c) => c.table === 'photos')).toMatchObject({ n: 1, label: 'photo' })
    expect(parsed.backup.settings).toEqual({ name: 'Asha', time: 'dusk' })

    // the device changes after the backup: a new note, a renamed person
    S().saveNote({ text: 'Not in the backup' })
    S().setSettings({ name: 'Someone else' })
    await settle()
    const notesBefore = Object.keys(S().notes).length

    await S().restoreBackup(parsed.backup)
    await settle()
    expect(Object.values(S().notes).map((n) => n.text)).toEqual(['Buy oats'])
    expect(S().settings.name).toBe('Asha')
    const photo = Object.values(S().photos)[0]
    expect(new Uint8Array(await photo.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 250]))
    expect((await db.notes.toArray()).map((n) => n.text)).toEqual(['Buy oats']) // saved, not just shown
    expect(S().toast?.label).toBe('Restored your backup')

    S().undo()
    await settle()
    expect(Object.keys(S().notes)).toHaveLength(notesBefore)
    expect(S().settings.name).toBe('Someone else')
    expect(await db.notes.count()).toBe(notesBefore)
  })

  it('a damaged or wrong file is refused in plain words, and nothing is changed', async () => {
    const good = JSON.stringify(await makeBackup(db))
    const before = JSON.stringify([S().habits, S().notes])
    const refuse = (text: string, why: RegExp) => { const r = parseBackup(text); expect(r.ok).toBe(false); if (!r.ok) expect(r.error).toMatch(why) }
    refuse(good.slice(0, good.length / 2), /can't be read.*damaged or cut short/)
    refuse('{"hello": 1}', /isn't a Hearthbloom backup/)
    refuse(JSON.stringify({ ...JSON.parse(good), format: 99 }), /newer version/)
    const bad = JSON.parse(good)
    bad.tables.habits[0].target = 'lots'
    refuse(JSON.stringify(bad), /habit 1 looks wrong: its target isn't a positive number/)
    const twice = JSON.parse(good)
    twice.tables.notes.push(twice.tables.notes[0])
    refuse(JSON.stringify(twice), /lists note \d+ twice/)
    const photo = JSON.parse(good)
    photo.tables.photos[0].data = 'not base64!'
    refuse(JSON.stringify(photo), /picture data is damaged/)
    expect(JSON.stringify([S().habits, S().notes])).toBe(before)
  })

  it('a backup of an empty device is fine, and the starter habits are not doubled by a restore', async () => {
    const parsed = parseBackup(JSON.stringify(await makeBackup(db)))
    if (!parsed.ok) throw new Error(parsed.error)
    const n = S().habits.length
    await S().restoreBackup(parsed.backup)
    await settle()
    expect(S().habits).toHaveLength(n)
    expect(new Set(S().habits.map((h) => h.name)).size).toBe(n)
    expect(today).toMatch(/^\d{4}/)
  })
})
