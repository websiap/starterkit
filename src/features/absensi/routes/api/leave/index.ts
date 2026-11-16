import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isFailure } from '@/features/common/contract'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { ATTACHMENT } from '@/features/files/contract'
import { parseJpegDataUrl, storeJpeg } from '@/features/files/server'
import { parseLeave } from '@/features/leave/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListMyLeave(c.get('user').id, new URL(c.req.url).search))

/** An employee files a request. `attachment` (optional) is a JPEG data URL, like a selfie. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const leave = parseLeave(input)
  if (!leave) return c.json({ error: 'Pilih jenis izin, isi tanggal mulai dan selesai (maks. 90 hari), dan alasan (maks. 1000 karakter).' }, 400)
  let key: string | null = null
  if (input?.attachment !== undefined && input.attachment !== null) {
    const bytes = parseJpegDataUrl(input.attachment, ATTACHMENT.maxBytes)
    if (!bytes) return c.json({ error: 'Lampiran harus berupa foto atau scan JPEG (maks. 330 KB). PDF belum didukung.' }, 400)
    key = await storeJpeg(c.env.FILES, 'leave', bytes)
  }
  const result = await database(c.env).absensiCreateLeave(c.get('user').id, leave, key)
  if (isFailure(result) && key) await c.env.FILES.delete(key)
  return respond(c, result, 201)
}
