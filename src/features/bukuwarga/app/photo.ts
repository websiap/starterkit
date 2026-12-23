import { queryClient, RequestError } from '@/ui/shared'
import { BAD_PHOTO, MAX_PHOTO } from '../contract'

// Photos in the officer's browser: made smaller, then sent. The server checks the bytes and the size again.

export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp'
export const photoUrl = (id: number) => `/api/bukuwarga/files/${id}`

async function smaller(file: File, max = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(BAD_PHOTO) }), scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // PNG stays PNG, so a signature keeps its transparent background.
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.82))
  return blob && blob.size < file.size ? blob : file
}
/** Sends one photo as `photo` to `path`; every query is refreshed after. */
export async function sendPhoto(path: string, file: File) {
  const form = new FormData()
  const photo = await smaller(file)
  if (photo.size > MAX_PHOTO) throw new Error(BAD_PHOTO)
  form.append('photo', photo, 'foto')
  const response = await fetch(path, { method: 'POST', body: form }), data = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new RequestError(data.error || 'Foto gagal dikirim. Coba lagi.', response.status, data)
  await queryClient.invalidateQueries()
}
