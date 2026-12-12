// Browser side of a media upload: shrink an image, then send the file in parts (docs/mizwala/SPEC.md, "Media storage").
import { request } from '@/ui/shared'

const MAX_SIDE = 1920

/** A JPG or WebP shrunk to at most 1920 px on its longer side (as JPG); a PNG stays PNG (it may be transparent). A heavy file
 * already small in pixels is re-encoded only when that makes it lighter. */
export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) { bitmap.close(); return file }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.85))
  if (!blob || (scale === 1 && blob.size >= file.size)) return file // too large in pixels: always the smaller copy
  return new File([blob], file.name.replace(/\.\w+$/, type === 'image/png' ? '.png' : '.jpg'), { type })
}

async function sendPart(id: string, part: number, blob: Blob): Promise<{ part: number; etag: string }> {
  for (let attempt = 1; ; attempt++) {
    const form = new FormData()
    form.set('part', String(part))
    form.set('file', blob, 'part')
    try {
      const response = await fetch(`/api/admin/mizwala/media/${id}/parts`, { method: 'POST', body: form })
      const data = await response.json() as { part: number; etag: string; error?: string }
      if (response.ok) return data
      if (response.status < 500 || attempt >= 3) throw new Error(data.error || 'Gagal mengunggah.')
    } catch (error) {
      if (attempt >= 3) throw error
    }
    await new Promise(resolve => setTimeout(resolve, attempt * 1500))
  }
}

/** Uploads `file` and reports progress from 0 to 1. On failure the unfinished upload is cancelled. */
export async function uploadMedia(file: File, onProgress: (fraction: number) => void): Promise<void> {
  const { id, parts, partSize } = await request<{ id: string; parts: number; partSize: number }>('/api/admin/mizwala/media', 'POST', { name: file.name, mime: file.type, size: file.size })
  try {
    const etags = []
    for (let n = 1; n <= parts; n++) {
      etags.push(await sendPart(id, n, file.slice((n - 1) * partSize, n * partSize)))
      onProgress(n / parts)
    }
    await request(`/api/admin/mizwala/media/${id}/complete`, 'POST', { parts: etags })
  } catch (error) {
    await fetch(`/api/admin/mizwala/media/${id}`, { method: 'DELETE' }).catch(() => {})
    throw error
  }
}
