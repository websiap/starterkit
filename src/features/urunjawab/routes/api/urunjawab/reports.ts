import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { positiveId } from '../../../contract'
import { reply } from '../../../http'

export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return c.json({ error: 'Input tidak valid.' }, 400)
  return reply(c, await database(c.env).urunjawabReport(c.get('user').id, {
    postId: positiveId(body.post_id), commentId: positiveId(body.comment_id), reason: body.reason, note: body.note,
  }), 201)
}
