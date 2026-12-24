export interface VisionItem {
  id: string
  title: string
  step: string
  /** 0..100 */
  progress: number
  /** built-in illustration key, used when there is no photo */
  art: string
  photoId?: string
  order: number
  /** desktop board position: x as a share of the board width, y in px */
  x?: number
  y?: number
  tilt: number
}
export interface PhotoRow { id: string; blob: Blob; w: number; h: number }

export const PHOTO_MAX = 1600
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const PHOTO_MAX_BYTES = 30 * 1024 * 1024

export const checkPhoto = (f: { type: string; size: number }) =>
  !PHOTO_TYPES.includes(f.type) ? "That file isn't a photo this app can use. Choose a JPEG, PNG or WebP image."
    : f.size > PHOTO_MAX_BYTES ? 'That photo is over 30 MB. Choose a smaller one.'
    : null

/** Scale (w, h) down to fit within max on the long side; never scales up. */
export const fitWithin = (w: number, h: number, max = PHOTO_MAX) => {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

export const STORAGE_FULL = 'Storage on this device is full, so the photo was not saved. Remove some photos or free up space, then try again.'

/**
 * Decode, shrink to 1600px and re-encode as JPEG. Re-encoding through a canvas keeps only pixels,
 * so EXIF data (GPS location included) is dropped. Orientation is applied first so photos stay upright.
 */
export async function preparePhoto(file: File): Promise<Omit<PhotoRow, 'id'>> {
  const bad = checkPhoto(file)
  if (bad) throw new Error(bad)
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new Error("That photo couldn't be opened. It may be damaged; try another.") }
  const { w, h } = fitWithin(bmp.width, bmp.height)
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // transparent PNGs get a white background in JPEG
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })
  const est = await navigator.storage?.estimate?.().catch(() => undefined)
  if (est?.quota != null && est.usage != null && est.quota - est.usage < blob.size * 2) throw new Error(STORAGE_FULL)
  return { blob, w, h }
}

export const ARTS = [
  { id: 'mountain', label: 'Mountains' },
  { id: 'sea', label: 'Seaside' },
  { id: 'cottage', label: 'Cottage' },
  { id: 'garden', label: 'Garden' },
  { id: 'balloon', label: 'Journey' },
  { id: 'stars', label: 'Night sky' },
] as const
