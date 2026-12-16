import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { TASK_LIMITS } from '../../../../../contract-tasks'
import { sendId } from '../../../../../contract'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ name }`: a new item at the end of the checklist. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ceklis tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  if (!name || name.length > TASK_LIMITS.cardName) return invalid(c, `Nama item wajib diisi, paling banyak ${TASK_LIMITS.cardName} karakter.`)
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return answer(c, clientId)
  return answer(c, await database(c.env).ruangtimCreateItem(userIdOf(c), id, name, clientId), 201)
}
