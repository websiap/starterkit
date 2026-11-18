// Images in the organizer's browser: shrink before upload (at most `max` pixels on the long side, WebP, or JPEG where
// the browser cannot write WebP), then send as multipart. The server checks the bytes and a 2 MB limit.
import { queryClient, RequestError } from '@/ui/shared'

export async function compressImage(file: File, max = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Pilih berkas gambar.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Gambar tidak bisa dibaca. Coba JPG atau PNG.') })
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  const webp = await encode('image/webp')
  const blob = webp?.type === 'image/webp' ? webp : await encode('image/jpeg')
  if (!blob) throw new Error('Gambar tidak bisa diproses.')
  return blob
}

/** Shrinks and uploads one image to `path`. Answers the server's JSON; refreshes every query after. */
export async function uploadImage<T = { key: string }>(path: string, file: File, max?: number): Promise<T> {
  const blob = await compressImage(file, max)
  const form = new FormData()
  form.append('file', blob, blob.type === 'image/webp' ? 'image.webp' : 'image.jpg')
  const response = await fetch(path, { method: 'POST', body: form })
  const data = await response.json() as T & { error?: string }
  if (!response.ok) throw new RequestError(data.error || 'Gagal mengunggah gambar.', response.status, data)
  void queryClient.invalidateQueries()
  return data
}
