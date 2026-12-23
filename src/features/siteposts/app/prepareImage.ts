// Copied from ai-agent-meal-helper's upload.ts, and always a JPEG here: the only kind the Worker and the connector take.
import { ARTICLE_LIMITS, ARTICLE_MESSAGES } from '@/features/siteposts/article'

/** The chosen picture as a JPEG of at most 2,000 px and 1.5 MB. Throws the sentence to show when it cannot be one. */
export async function prepareImage(file: File): Promise<Blob> {
  const refused = new Error(ARTICLE_MESSAGES.badImage)
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw refused
  const bitmap = await createImageBitmap(file).catch(() => { throw refused })
  try {
    const scale = Math.min(1, ARTICLE_LIMITS.imageSide / Math.max(bitmap.width, bitmap.height))
    if (!canvasIsFaithful()) {
      // This browser alters pictures it draws: only one that is fine as it is can be used.
      if (scale === 1 && file.type === 'image/jpeg' && file.size <= ARTICLE_LIMITS.image) return file
      throw new Error('Browser ini mengacak gambar saat memperkecilnya. Pilih JPG yang sudah kecil (maksimal 2.000 piksel dan 1,5 MB), atau pakai browser lain.')
    }
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    const context = canvas.getContext('2d')!
    // A JPEG has no transparency: white shows through, not black.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
      if (blob.type === 'image/jpeg' && blob.size <= ARTICLE_LIMITS.image) return blob
    }
    throw refused
  } finally {
    bitmap.close()
  }
}

/**
 * Browsers with anti-fingerprinting (Brave, Firefox with resistFingerprinting, privacy extensions) add noise to canvas pixels,
 * which turns a photo into stripes. Draw a flat colour and read it back: if the pixels differ, the canvas cannot be trusted.
 */
function canvasIsFaithful(): boolean {
  try {
    const context = new OffscreenCanvas(16, 16).getContext('2d')
    if (!context) return false
    context.fillStyle = 'rgb(37, 99, 171)'
    context.fillRect(0, 0, 16, 16)
    const pixels = context.getImageData(0, 0, 16, 16).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== 37 || pixels[i + 1] !== 99 || pixels[i + 2] !== 171 || pixels[i + 3] !== 255) return false
    }
    return true
  } catch {
    return false
  }
}
