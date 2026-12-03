import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad, helpFailed, idParam, invalidId, positiveId } from '@/features/feedback/http'

/** `{ productId, markDone }` (Pengelola): publishes a draft; `markDone` sets its linked posts to Selesai in the same write. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  if (typeof (body?.markDone ?? false) !== 'boolean') return bad(c, 'Tandai Selesai harus ya atau tidak.')
  const entry = await database(c.env).feedbackPublishChangelog(productId, id, (body?.markDone ?? false) as boolean)
  return 'error' in entry ? helpFailed(c, entry.error) : c.json(entry)
}
