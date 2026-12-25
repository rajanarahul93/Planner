// The smaller copy of a photo that goes to the cloud: at most 1280px on the long side and under 900 KB,
// so it fits a Firestore document (1 MiB) with room to spare. The full-size photo stays on the device.
import { fitWithin } from '../lib/vision'
import type { Small } from './engine'

export const SMALL_SIDE = 1280
export const SMALL_BYTES = 900_000

export async function shrinkPhoto(blob: Blob, w: number, h: number): Promise<Small> {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    // no canvas (tests in Node): send it as it is
    return { data: new Uint8Array(await blob.arrayBuffer()), w, h, type: blob.type || 'image/jpeg' }
  }
  const bmp = await createImageBitmap(blob)
  try {
    // shortcut: tries smaller sizes and lower quality until it fits; a very detailed photo may end up softer than needed
    for (const side of [SMALL_SIDE, 1024, 800, 640]) {
      const s = fitWithin(bmp.width, bmp.height, side)
      const c = new OffscreenCanvas(s.w, s.h)
      c.getContext('2d')!.drawImage(bmp, 0, 0, s.w, s.h)
      for (const quality of [0.82, 0.7, 0.55]) {
        const out = await c.convertToBlob({ type: 'image/jpeg', quality })
        if (out.size < SMALL_BYTES) return { data: new Uint8Array(await out.arrayBuffer()), w: s.w, h: s.h, type: 'image/jpeg' }
      }
    }
    throw new Error('photo too detailed to shrink')
  } finally { bmp.close() }
}
