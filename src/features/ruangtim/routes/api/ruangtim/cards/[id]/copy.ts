import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { cardCopy } from '../../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ listId, name, keep, position }`. Attachments are copied to new R2 objects after the rows are written. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Tugas tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const copy = cardCopy(body)
  if ('error' in copy) return answer(c, copy)
  const result = await database(c.env).ruangtimCopyCard(userIdOf(c), id, copy)
  if ('error' in result) return answer(c, result)
  for (const file of result.files) {
    if (await c.env.FILES.head(file.to)) continue
    const object = await c.env.FILES.get(file.from)
    if (!object) return c.json({ error: 'Lampiran sumber tidak tersedia. Salinan belum lengkap.' }, 409)
    await c.env.FILES.put(file.to, object.body, { httpMetadata: object.httpMetadata, onlyIf: { etagDoesNotMatch: '*' } })
  }
  return c.json({ id: result.id }, 201)
}
