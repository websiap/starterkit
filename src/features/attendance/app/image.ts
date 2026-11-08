import { SELFIE } from '@/features/files/contract'

const dataUrlBytes = (url: string) => Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4)

/**
 * Draws the source onto a canvas no larger than SELFIE.maxSide and encodes it as JPEG, lowering the quality until the
 * result fits SELFIE.maxBytes. Returns null if even the lowest quality is too big.
 */
export function toJpegDataUrl(source: CanvasImageSource, width: number, height: number): string | null {
  const scale = Math.min(1, SELFIE.maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  for (const quality of [0.75, 0.55, 0.4, 0.3]) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (dataUrlBytes(url) <= SELFIE.maxBytes) return url
  }
  return null
}
