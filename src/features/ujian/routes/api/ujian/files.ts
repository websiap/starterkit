import type { Handler } from 'hono'
import { FILE_LIMITS } from '@/features/ujian/contract'
import { storeFile } from '@/features/ujian/file-store'
import { reply } from '@/features/ujian/http'
import type { Env } from '@/server/types'

export const upload = { maxSize: FILE_LIMITS.audio + 64 * 1024 }
/** Whether this app has a place for files. */
export const GET: Handler<Env> = c => c.json({ on: !!c.env.FILES })
/** multipart/form-data: `kind` (`image` or `audio`) and `file`. */
export const POST: Handler<Env> = async c => {
  const form = await c.req.formData()
  return reply(c, await storeFile(c, form.get('file'), form.get('kind')), 201)
}
