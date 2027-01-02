// Shrinks a picture in the browser before it is uploaded (SPEC §7.4, item 12): a phone photo goes up at 1600 pixels on
// its longest side. Transparency is kept, an animation is left alone, and the original goes up whenever shrinking fails
// or does not make the file smaller.
import { sniffImage, type MediaType } from '@/features/cms/media/contract'

export const SHRINK_SIDE = 1600
const QUALITY = 0.85

/** A decoded picture that can be drawn at another size. */
export type Decoded = { width: number; height: number; draw: (width: number, height: number, type: string) => Promise<Blob | null>; close: () => void }
export type Decoder = (file: Blob) => Promise<Decoded>

const word = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

/** An animated PNG says so in an `acTL` chunk before its first image data. */
function movingPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const name = word(bytes, at + 4)
    if (name === 'acTL') return true
    if (name === 'IDAT') return false
  }
  return false
}

/** Files that must go up unchanged: drawing them would keep only the first frame, or they are no picture at all. */
export function asItIs(bytes: Uint8Array): boolean {
  const type: MediaType | null = sniffImage(bytes)
  switch (type) {
    case 'image/jpeg': return false
    case 'image/png': return movingPng(bytes)
    case 'image/webp': return word(bytes, 12) === 'VP8X' && (bytes[20]! & 0x02) !== 0
    case 'image/avif': return word(bytes, 8) === 'avis'
    default: return true
  }
}

/** The size to draw at, or null when the picture is small enough. */
export function shrunkSize(width: number, height: number): [number, number] | null {
  const longest = Math.max(width, height)
  if (longest <= SHRINK_SIDE) return null
  const scaled = (side: number) => Math.max(1, Math.round(side * SHRINK_SIDE / longest))
  return [scaled(width), scaled(height)]
}

const browserDecoder: Decoder = async (file) => {
  // A photo taken sideways is turned upright here, as the browser would show it.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  return {
    width: bitmap.width, height: bitmap.height,
    draw: (width, height, type) => {
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return Promise.resolve(null)
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)
      return new Promise(resolve => canvas.toBlob(resolve, type, QUALITY))
    },
    close: () => bitmap.close(),
  }
}

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export async function shrink(file: File, decode: Decoder = browserDecoder): Promise<File> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (asItIs(bytes)) return file
    const picture = await decode(file)
    try {
      const size = shrunkSize(picture.width, picture.height)
      if (!size) return file
      const from = sniffImage(bytes)!
      // JPEG has no transparency to lose; AVIF cannot be written by a canvas, and WebP keeps its transparency.
      const blob = await picture.draw(...size, from === 'image/avif' ? 'image/webp' : from)
      if (!blob || !blob.size || blob.size >= file.size || !EXTENSION[blob.type]) return file
      const name = blob.type === from ? file.name : `${file.name.replace(/\.[^.]*$/, '')}.${EXTENSION[blob.type]}`
      return new File([blob], name, { type: blob.type })
    } finally { picture.close() }
  } catch { return file }
}
