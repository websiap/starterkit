// Uploads one image to the media library (multipart, so not through `request`, which sends JSON).
import type { MediaItem } from '@/features/cms/media/contract'
import { queryClient } from '@/ui/shared'
import { shrink } from './shrink'

export async function uploadMedia(file: File): Promise<MediaItem> {
  const form = new FormData()
  form.set('file', await shrink(file))
  const response = await fetch('/api/admin/media', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as MediaItem & { error?: string }
  if (!response.ok) throw new Error(data.error || 'Gagal mengunggah gambar.')
  void queryClient.invalidateQueries()
  return data
}

export const mediaUrl = (id: number) => `/api/admin/media/${id}/file`
export const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
