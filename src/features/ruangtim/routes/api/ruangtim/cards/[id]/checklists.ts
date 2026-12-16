import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checklistName } from '../../../../../contract-tasks'
import { sendId } from '../../../../../contract'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ name }`: a new checklist on the card. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Tugas tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const name = checklistName(body)
  if (typeof name !== 'string') return answer(c, name)
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return answer(c, clientId)
  return answer(c, await database(c.env).ruangtimCreateChecklist(userIdOf(c), id, name, clientId), 201)
}
