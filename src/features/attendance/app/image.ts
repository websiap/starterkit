
const dataUrlBytes = (url: string) => Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4)

export type ImageLimits = { maxBytes: number; maxSide: number }

/**
 * Draws the source onto a canvas no larger than `limits.maxSide` and encodes it as JPEG, lowering the quality until the
 * result fits `limits.maxBytes`. Returns null if even the lowest quality is too big.
 */
export function toJpegDataUrl(source: CanvasImageSource, width: number, height: number, limits: ImageLimits): string | null {
  const scale = Math.min(1, limits.maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  for (const quality of [0.75, 0.55, 0.4, 0.3]) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (dataUrlBytes(url) <= limits.maxBytes) return url
  }
  return null
}

/** An image file (any format the browser can read) as a JPEG data URL within the limits; null if it cannot be read or fit. */
export async function fileToJpegDataUrl(file: File, limits: ImageLimits): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file)
    const url = toJpegDataUrl(bitmap, bitmap.width, bitmap.height, limits)
    bitmap.close()
    return url
  } catch { return null }
}
