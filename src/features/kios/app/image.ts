// Images in the browser: shrink before upload (at most `max` pixels on the long side, WebP, or JPEG where the browser
// cannot write WebP), then upload. Copied from shopkit's image.ts and ImagesField (usecase/event's app/image.ts).
// A GIF is sent as is, to keep its animation. The server checks the bytes and the 2 MB limit.
import { send } from '@/ui/shared'
import { LIMITS, MESSAGES } from '../contract'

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

/** Uploads one image and answers its key (served at /media/:key). */
export async function uploadImage(file: File): Promise<string> {
  const gif = file.type === 'image/gif'
  if (gif && file.size > LIMITS.imageBytes) throw new Error(MESSAGES.imageTooLarge)
  const blob = gif ? file : await compressImage(file)
  const form = new FormData()
  form.append('file', blob, gif ? 'image.gif' : blob.type === 'image/webp' ? 'image.webp' : 'image.jpg')
  const response = await send('/api/admin/kios/media', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { key?: string; error?: string }
  if (!response.ok || !data.key) throw new Error(data.error ?? 'Gagal mengunggah gambar.')
  return data.key
}
