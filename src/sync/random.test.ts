// Three devices make random changes, go offline and online, and sync in random order. However it goes,
// once all are online and synced they must hold exactly the same, and counts must add up.
// SEEDS=500 npx vitest run random   (default 40 in the normal test run; SEED_BASE moves the range); SEED=1234 repeats one.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { nextTaskId, type Patch } from '../store'
import { FakeCloud } from './remote'
import { Device } from './testkit'

const DAYS = ['2026-12-24', '2026-12-25']
const WORDS = ['snow', 'tea', 'walk', 'Sam', 'bread', 'rain', 'book', 'fern']

/** A small seeded random generator (mulberry32), so a failing seed can be repeated exactly. */
const rng = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

async function run(seed: number) {
  const r = rng(seed)
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  let T = 1_800_000_000_000
  const cloud = new FakeCloud(() => T)
  await cloud.as('alice').setMeta({ epoch: 1, v: 1 })
  const skews = [0, 120_000 - Math.floor(r() * 240_000), -Math.floor(r() * 3_600_000)]
  const ds = await Promise.all(skews.map((s, i) => new Device(cloud, `r${seed}-${'ABC'[i]}`, 'alice', 0, () => T + s).open()))
  const log: string[] = []
  // what counts must add up to: every +n still in effect, on any device
  let water = 0
  const undoable = new Map<Device, ('water' | 'other' | 'timer')[]>(ds.map((d) => [d, []]))
  const goal = { id: 'g1', title: 'Run', steps: ['s1', 's2', 's3'].map((id) => ({ id, text: id, done: false })), at: 1, order: 0 }
  try {
    // shared starting point
    await ds[0].edit({
      habits: {
        w: { id: 'w', name: 'Water', icon: 'x', color: 'sky', type: 'count', target: 8, order: 0, archived: false },
        m: { id: 'm', name: 'Meditate', icon: 'x', color: 'sky', type: 'timer', target: 10, order: 1, archived: false },
        c: { id: 'c', name: 'Stretch', icon: 'x', color: 'sky', type: 'check', target: 1, order: 2, archived: false },
      },
      goals: { g1: goal },
      plans: { r1: { id: 'r1', kind: 'task', title: 'Water plants', day: DAYS[0], repeat: 'daily', at: 1 } },
    })
    ds[0].steps = []
    // every device writes once, so each has measured its clock against the server's before the random part
    const setName = async (d: Device, name: string) => {
      const s = (await d.db.settings.get('settings'))?.value as { name?: string } | undefined
      await d.db.transaction('rw', [d.db.settings, d.db.outbox, d.db.syncmeta, d.db.syncstate], async () => {
        await d.db.settings.put({ key: 'settings', value: { ...s, name, time: 'auto' } })
        await d.engine.hook().settings({ name, time: 'auto' }, { name: s?.name ?? '', time: 'auto' })
      })
    }
    for (const d of ds) { T += 1000; await setName(d, `start ${d.name}`); await d.sync() }
    for (const d of ds) await d.sync()
    // the latest name, by real time, must win everywhere
    let latest = `start ${ds[2].name}`

    for (let step = 0; step < 40; step++) {
      T += 1 + Math.floor(r() * 60_000)
      const d = pick(ds)
      const kinds = undoable.get(d)!
      const op = r()
      const day = pick(DAYS)
      if (op < 0.05) {
        const id = pick(['p1', 'p2'])
        const v = await d.db.vision.get(`v-${id}`)
        const p: Patch = v
          ? { vision: { [`v-${id}`]: null }, photos: { [id]: null } }
          : { vision: { [`v-${id}`]: { id: `v-${id}`, title: id, step: '', progress: 0, art: 'sea', photoId: id, order: 0, tilt: 0 } }, photos: { [id]: { id, blob: new Blob([new Uint8Array(64).fill(step)], { type: 'image/jpeg' }), w: 4, h: 3 } } }
        await d.edit(p); kinds.push('other'); log.push(`${d.name} photo ${v ? 'remove' : 'add'} ${id}`)
      } else if (op < 0.12) {
        const id = pick(['n1', 'n2', 'n3'])
        const cur = await d.db.notes.get(id)
        const x = r()
        const p: Patch = { notes: { [id]: !cur || x < 0.5 ? { id, text: `${pick(WORDS)} ${pick(WORDS)}`, pinned: !!cur?.pinned, at: 1, updated: T } : x < 0.75 ? { ...cur, pinned: !cur.pinned } : null } }
        await d.edit(p); kinds.push('other'); log.push(`${d.name} note ${id}`)
      } else if (op < 0.27) {
        const n = 1 + Math.floor(r() * 3)
        const id = `w|${day}`
        const cur = (await d.db.entries.get(id))?.value ?? 0
        await d.edit({ entries: { [id]: { id, habitId: 'w', day, value: cur + n } } })
        kinds.push('water'); water += n; log.push(`${d.name} water +${n} ${day}`)
        ;(d as unknown as { adds: number[] }).adds = [...((d as unknown as { adds?: number[] }).adds ?? []), n]
      } else if (op < 0.35) {
        const id = `c|${day}`
        const cur = await d.db.entries.get(id)
        await d.edit({ entries: { [id]: cur ? null : { id, habitId: 'c', day, value: 1 } } }); kinds.push('other'); log.push(`${d.name} check ${day}`)
      } else if (op < 0.43) {
        const running = (await d.db.timers.get('m'))?.startedAt
        if (running == null) { await d.edit({ timers: { m: T } }); log.push(`${d.name} timer start`) }
        else {
          const id = `m|${DAYS[1]}`
          const cur = (await d.db.entries.get(id))?.value ?? 0
          await d.edit({ timers: { m: null }, entries: { [id]: { id, habitId: 'm', day: DAYS[1], value: cur + 60 + Math.floor(r() * 600) } } }); log.push(`${d.name} timer stop`)
        }
        kinds.push('timer')
      } else if (op < 0.53) {
        const cur = await d.db.journal.get(day)
        const text = cur && r() < 0.6 ? `${cur.text} ${pick(WORDS)}` : `${pick(WORDS)}.`
        await d.edit({ journal: { [day]: { day, text: text.slice(-3000), good: cur?.good ?? ['', '', ''], updated: T } } }); kinds.push('other'); log.push(`${d.name} journal ${day}`)
      } else if (op < 0.61) {
        const g = await d.db.goals.get('g1')
        if (g) { const i = Math.floor(r() * g.steps.length); await d.edit({ goals: { g1: { ...g, steps: g.steps.map((s, j) => (j === i ? { ...s, done: !s.done } : s)) } } }); kinds.push('other'); log.push(`${d.name} step ${i}`) }
      } else if (op < 0.69) {
        const tasks = (await d.db.plans.toArray()).filter((p) => p.repeat)
        const t = tasks.length ? pick(tasks) : undefined
        if (t && !t.done) {
          const next = nextTaskId(t.id)
          const p: Patch = { plans: { [t.id]: { ...t, done: true, doneAt: T, nextId: t.nextId ?? next } } }
          if (!t.nextId) p.plans![next] = { id: next, kind: 'task', title: t.title, day: DAYS[1], repeat: 'daily', at: T }
          await d.edit(p); kinds.push('other'); log.push(`${d.name} tick ${t.id}`)
        } else if (t && r() < 0.5) { await d.edit({ plans: { [t.id]: null } }); kinds.push('other'); log.push(`${d.name} delete ${t.id}`) }
      } else if (op < 0.74) {
        const name = `${pick(WORDS)} ${step}`
        await setName(d, name)
        latest = name
        log.push(`${d.name} name ${name}`)
      } else if (op < 0.84) {
        const kind = kinds.pop()
        if (kind && kind !== 'timer') {
          if (kind === 'water') water -= (d as unknown as { adds: number[] }).adds.pop()!
          await d.undo(); log.push(`${d.name} undo ${kind}`)
        } else if (kind) kinds.push(kind)
      } else if (op < 0.92) {
        d.offline = !d.remote.offline; log.push(`${d.name} ${d.remote.offline ? 'offline' : 'online'}`)
      } else {
        await d.sync(); log.push(`${d.name} sync`)
      }
    }
    // a step's undo only reaches its own device's steps: forget the rest before settling
    for (const d of ds) d.offline = false
    for (let round = 0; round < 4; round++) for (const d of ds) { T += 1000; await d.sync() }
    const snaps = await Promise.all(ds.map((d) => d.snapshot()))
    expect(snaps[1], `seed ${seed}: B differs from A`).toEqual(snaps[0])
    expect(snaps[2], `seed ${seed}: C differs from A`).toEqual(snaps[0])
    const total = (snaps[0].entries as { habitId: string; value: number }[]).filter((e) => e.habitId === 'w').reduce((a, e) => a + e.value, 0)
    expect(total, `seed ${seed}: water should add up`).toBe(water)
    expect((snaps[0].settings as { name: string }[])[0].name, `seed ${seed}: the latest name should win`).toBe(latest)
    for (const d of ds) expect(await d.waiting(), `seed ${seed}: ${d.name} still has changes waiting`).toBe(0)
  } catch (e) {
    console.log(`FAILED seed ${seed} (repeat with SEED=${seed}); last steps:\n  ${log.slice(-15).join('\n  ')}`)
    if (process.env.DEBUG) console.log(JSON.stringify({ T, skews, offsets: ds.map((d) => d.engine.offset), doc: cloud.store('alice').rows.get('settings~settings'), names: log.filter((l) => / name /.test(l)), outbox: await Promise.all(ds.map((d) => d.db.outbox.toArray())), meta: await Promise.all(ds.map((d) => d.db.syncmeta.get('settings~settings'))) }, null, 1))
    throw e
  } finally {
    await Promise.all(ds.map((d) => d.close()))
  }
}

const one = process.env.SEED ? [Number(process.env.SEED)] : null
const count = Number(process.env.SEEDS ?? 40)
describe('three devices, random changes, offline and online', () => {
  it(one ? `seed ${one[0]}` : `${count} seeds all end identical`, async () => {
    const failed: number[] = []
    for (const seed of one ?? Array.from({ length: count }, (_, i) => Number(process.env.SEED_BASE ?? 1000) + i)) {
      try { await run(seed) } catch (e) { failed.push(seed); if (failed.length === 1) console.log(e) }
    }
    if (failed.length) console.log(`failed seeds: ${failed.join(', ')}`)
    expect(failed).toEqual([])
  }, 3_600_000)
})
