// Simulated devices for sync tests: each has its own account database and engine, and changes rows the
// way the app's store does (one database step that saves the rows and queues them for upload).
import { AccountDB } from '../db'
import type { Patch } from '../store'
import { Engine } from './engine'
import { SYNC_TABLES } from './model'
import { FakeCloud, type FakeRemote, type Remote } from './remote'

type T = keyof Patch
let n = 0

export class Device {
  db: AccountDB
  engine: Engine
  remote: FakeRemote
  /** undo steps: what each edit replaced, and what it wrote */
  steps: { before: Patch; after: Patch }[] = []
  constructor(cloud: FakeCloud | Remote, public name: string, uid = 'alice', public skew = 0, now?: () => number) {
    this.db = new AccountDB(`test-${name}-${++n}-${Math.random().toString(36).slice(2)}`)
    this.remote = (cloud instanceof FakeCloud ? cloud.as(uid) : cloud) as FakeRemote
    this.engine = new Engine(this.db, this.remote, { now: now ?? (() => Date.now() + skew), overlap: 10 })
  }
  async open(epoch = 1) { await this.engine.open(); await this.engine.setEpoch(epoch); return this }
  set offline(v: boolean) { this.remote.offline = v }

  private tables() { return [...Object.keys(SYNC_TABLES), 'photos', 'outbox', 'syncmeta', 'syncstate'].map((t) => this.db.table(t)) }

  /** Save a patch as the store does, returning what it replaced. */
  async edit(p: Patch) {
    const before: Patch = {}
    await this.db.transaction('rw', this.tables(), async () => {
      for (const [t, rows] of Object.entries(p) as [T, Record<string, unknown>][]) {
        const tab = this.db.table(t)
        const b: Record<string, unknown> = {}
        for (const [k, row] of Object.entries(rows)) {
          const cur = await tab.get(k)
          b[k] = t === 'timers' ? (cur as { startedAt?: number } | undefined)?.startedAt ?? null : cur ?? null
          if (row == null) await tab.delete(k)
          else await tab.put(t === 'timers' ? { habitId: k, startedAt: row } : (row as object))
        }
        ;(before as Record<string, unknown>)[t] = b
      }
      await this.engine.record(p, before)
    })
    this.steps.push({ before, after: p })
    return before
  }

  /** Undo the last step as the store does: counts take back only what the step added; rows changed since are left alone. */
  async undo() {
    const step = this.steps.pop()
    if (!step) return
    const p: Patch = {}
    for (const [t, rows] of Object.entries(step.before) as [T, Record<string, unknown>][]) {
      for (const [k, was] of Object.entries(rows)) {
        const now = t === 'timers' ? ((await this.db.table(t).get(k)) as { startedAt?: number } | undefined)?.startedAt ?? null : (await this.db.table(t).get(k)) ?? null
        const after = (step.after as Record<string, Record<string, unknown>>)[t][k] ?? null
        let back: unknown = was
        if (JSON.stringify(now) !== JSON.stringify(after)) {
          if (t !== 'entries' || now == null) continue
          const d = Number((after as { value?: number } | null)?.value ?? 0) - Number((was as { value?: number } | null)?.value ?? 0)
          const value = Math.max(0, (now as { value: number }).value - d)
          back = value ? { ...(now as object), value } : null
        }
        ;((p as Record<string, Record<string, unknown>>)[t] ??= {})[k] = back
      }
    }
    await this.edit(p)
    this.steps.pop() // an undo is not itself undoable here
  }

  sync() { return this.engine.cycle() }

  /** Everything this device holds, in a form two devices can be compared by. */
  async snapshot() {
    const out: Record<string, unknown> = {}
    for (const t of Object.keys(SYNC_TABLES)) {
      const rows = await this.db.table(t).toArray()
      out[t] = t === 'settings'
        ? rows.filter((r) => r.key === 'settings').map((r) => ({ name: r.value?.name, time: r.value?.time }))
        : rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    }
    // photos: the same ones everywhere (each device may hold its own size of one)
    out.photos = (await this.db.photos.toCollection().primaryKeys()).sort()
    return out
  }
  async waiting() { return (await this.db.outbox.toArray()).filter((o) => !o.aside).length }
  close() { this.db.close(); return this.db.delete() }
}
