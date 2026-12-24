// Images are made small in the browser before they are sent (SPEC 3): at most 1,200 px, WebP, under the limit.
import { request, RequestError, send } from '@/ui/shared'
import { FILE_LIMITS, TOO_LARGE, WRONG_TYPE, type FileKind } from '../../contract'

const SIDE = 1200
export async function shrink(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error(WRONG_TYPE.image) }
  let scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height))
  try {
    for (let tries = 0; tries < 6; tries++, scale *= 0.75) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const pen = canvas.getContext('2d')!
      const encode = (type: string, quality: number) => new Promise<Blob | null>(done => canvas.toBlob(done, type, quality))
      pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      let made = await encode('image/webp', 0.85)
      if (made?.type !== 'image/webp') { // a browser without WebP: JPEG has no transparency, so draw on white
        pen.globalCompositeOperation = 'destination-over'; pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height)
        made = await encode('image/jpeg', 0.85)
      }
      if (made && made.size <= FILE_LIMITS.image) return made
    }
  } finally { bitmap.close() }
  throw new Error(TOO_LARGE.image)
}

export type Uploaded = { id: string; size: number; name: string }
export async function uploadFile(kind: FileKind, file: File): Promise<Uploaded> {
  if (kind === 'audio' && file.size > FILE_LIMITS.audio) throw new Error(TOO_LARGE.audio)
  const body = new FormData()
  body.set('kind', kind)
  body.set('file', kind === 'image' ? await shrink(file) : file, file.name)
  const response = await send('/api/ujian/files', { method: 'POST', body }), data = await response.json().catch(() => null) as (Uploaded & { error?: string }) | null
  if (!response.ok || !data) throw new RequestError(data?.error ?? 'File tidak bisa diunggah. Coba lagi.', response.status, data ?? {})
  return data
}
export const filesOn = () => request<{ on: boolean }>('/api/ujian/files')
export const megabytes = (size: number) => size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`
