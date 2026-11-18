import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { messageTaskInput } from '../../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** "Jadikan tugas": `{ listId, name, memberIds?, dueAt? }`. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Pesan tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = messageTaskInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimMessageToCard(userIdOf(c), id, input), 201)
}
