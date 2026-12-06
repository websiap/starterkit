// Uploads one image to the media library, downsized in the browser first (SPEC §1 "Media"): the longest side at most
// 1,600 px, saved as WebP at quality 0.85 (transparency kept). GIF (it may move) and AVIF go as they are. Pattern of
// usecase/ai-agent-meal-helper `meals/app/upload.ts`, including its check for canvases that add noise.
import type { MediaItem } from '@/features/blog/media/contract'
import { queryClient } from '@/ui/shared'

const MAX_SIDE = 1600
const QUALITY = 0.85

export async function uploadMedia(file: File, alt: string): Promise<MediaItem> {
  const form = new FormData()
  form.set('file', await downsize(file))
  form.set('alt', alt)
  const response = await fetch('/api/admin/media', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as MediaItem & { error?: string; fields?: Record<string, string> }
  if (!response.ok) throw new Error(data.fields?.alt ?? data.error ?? 'Gagal mengunggah gambar.')
  void queryClient.invalidateQueries()
  return data
}

/** The file as WebP within 1,600 px, or the original when it is a GIF or an AVIF, cannot be decoded, or the canvas is not faithful. */
export async function downsize(file: File): Promise<File> {
  if (file.type === 'image/gif' || file.type === 'image/avif' || typeof OffscreenCanvas === 'undefined') return file
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { return file }
  try {
    if (!canvasIsFaithful()) return file
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: QUALITY })
    // A browser that cannot encode WebP returns PNG: keep the original then, unless it is smaller.
    if (blob.type !== 'image/webp' && blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + (blob.type === 'image/webp' ? '.webp' : '.png'), { type: blob.type })
  } finally {
    bitmap.close()
  }
}

/**
 * Browsers with anti-fingerprinting add noise to canvas pixels, which turns a re-encoded photo into stripes. Draw a
 * flat colour and read it back: if the pixels differ, the original file is uploaded instead.
 */
function canvasIsFaithful(): boolean {
  try {
    const context = new OffscreenCanvas(16, 16).getContext('2d')
    if (!context) return false
    context.fillStyle = 'rgb(37, 99, 171)'
    context.fillRect(0, 0, 16, 16)
    const pixels = context.getImageData(0, 0, 16, 16).data
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] !== 37 || pixels[i + 1] !== 99 || pixels[i + 2] !== 171) return false
    return true
  } catch { return false }
}

export const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
