import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { Patch } from '../store'
import type { Small } from './engine'
import { FakeCloud } from './remote'
import { Device } from './testkit'

const devices: Device[] = []
const setup = async (n = 2) => {
  const cloud = new FakeCloud()
  await cloud.as('alice').setMeta({ epoch: 1, v: 1 })
  const ds = await Promise.all(Array.from({ length: n }, (_, i) => new Device(cloud, 'AB'[i]).open()))
  devices.push(...ds)
  return { cloud, ds }
}
afterEach(async () => { await Promise.all(devices.splice(0).map((d) => d.close())) })

const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill)
const shrinkTo = (n: number) => async (_b: Blob, w: number, h: number): Promise<Small> => ({ data: bytes(n, 1), w: Math.round(w / 2), h: Math.round(h / 2), type: 'image/jpeg' })
const setShrink = (d: Device, f: (b: Blob, w: number, h: number) => Promise<Small>) => { (d.engine as unknown as { opts: { shrink: typeof f } }).opts.shrink = f }
const polaroid = (id: string, photoId: string, size = 2000): Patch => ({
  vision: { [id]: { id, title: 'See the sea', step: '', progress: 0, art: 'sea', photoId, order: 0, tilt: 0 } },
  photos: { [photoId]: { id: photoId, blob: new Blob([bytes(size)], { type: 'image/jpeg' }), w: 1600, h: 1200 } },
})
const photoBytes = async (d: Device, id: string) => { const p = await d.db.photos.get(id); return p ? new Uint8Array(await p.blob.arrayBuffer()) : null }

describe('photos', () => {
  it('a photo goes up as its smaller copy and comes down on the other device with its polaroid', async () => {
    const { cloud, ds: [a, b] } = await setup()
    setShrink(a, shrinkTo(500))
    await a.edit(polaroid('v1', 'p1'))
    expect((await a.sync()).state).toBe('idle')
    const doc = cloud.store('alice').photos.get('p1')!
    expect(doc.d).toEqual({ w: 800, h: 600, type: 'image/jpeg' })
    expect((doc.data as Uint8Array).length).toBe(500)
    await b.sync()
    expect((await b.db.vision.get('v1'))?.photoId).toBe('p1')
    expect((await photoBytes(b, 'p1'))?.length).toBe(500)
    expect((await b.db.photos.get('p1'))?.w).toBe(800)
  })

  it("never replaces this device's full-size photo with the smaller copy, even fetching everything again", async () => {
    const { ds: [a] } = await setup(1)
    setShrink(a, shrinkTo(300))
    await a.edit(polaroid('v1', 'p1', 2000))
    await a.sync()
    a.engine.ppos = null
    await a.sync()
    expect((await photoBytes(a, 'p1'))?.length).toBe(2000)
    expect((await a.db.photos.get('p1'))?.w).toBe(1600)
  })

  it('a delete reaches the other device as a marker; undo brings the photo back everywhere', async () => {
    const { cloud, ds: [a, b] } = await setup()
    await a.edit(polaroid('v1', 'p1'))
    await a.sync(); await b.sync()
    await a.edit({ vision: { v1: null }, photos: { p1: null } })
    await a.sync(); await b.sync()
    expect(cloud.store('alice').photos.get('p1')).toMatchObject({ x: true, g: 1, d: {} })
    expect(cloud.store('alice').photos.get('p1')!.data).toBeUndefined()
    expect(await b.db.photos.get('p1')).toBeUndefined()
    expect(await b.db.vision.get('v1')).toBeUndefined()
    await a.undo()
    await a.sync(); await b.sync()
    expect(cloud.store('alice').photos.get('p1')).toMatchObject({ x: false, g: 2 })
    expect((await photoBytes(b, 'p1'))?.length).toBe(2000)
    expect((await b.db.vision.get('v1'))?.photoId).toBe('p1')
  })

  it('a photo the cloud refuses is set aside in plain words; the rest still goes up', async () => {
    const { cloud, ds: [a] } = await setup(1)
    setShrink(a, shrinkTo(1_000_001))
    await a.edit(polaroid('v1', 'p1'))
    await a.edit({ notes: { n1: { id: 'n1', text: 'still syncs', pinned: false, at: 1, updated: 1 } } })
    const r = await a.sync()
    expect(r.state).toBe('idle')
    expect(r.aside.map((x) => x.k)).toEqual(['photos~p1'])
    expect(r.aside[0].reason).toBe('the cloud refused it')
    expect(cloud.store('alice').rows.has('notes~n1')).toBe(true)
    expect(cloud.store('alice').rows.has('vision~v1')).toBe(true)
    expect((await photoBytes(a, 'p1'))?.length).toBe(2000) // kept on the device
  })

  it('a photo added on a device that never uploaded it is not deleted in the cloud by a stray delete', async () => {
    const { cloud, ds: [a] } = await setup(1)
    await a.edit(polaroid('v1', 'p1'))
    await a.edit({ vision: { v1: null }, photos: { p1: null } }) // added and removed before any sync
    await a.sync()
    expect(cloud.store('alice').photos.size).toBe(0)
    expect(await a.waiting()).toBe(0)
  })
})
