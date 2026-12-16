import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { sendId } from '../../../../../contract'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Item ceklis tidak ditemukan.' }, 404)
  const body = c.req.raw.body === null ? {} : await jsonInput(c)
  if (!body) return invalid(c)
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return answer(c, clientId)
  return answer(c, await database(c.env).ruangtimCopyItem(userIdOf(c), id, clientId), 201)
}
