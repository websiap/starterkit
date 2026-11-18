import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { roomMembersInput } from '../../../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../../../http'

/** `{ userIds, role? }`: adds people of the company to the room. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = roomMembersInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimAddRoomMembers(userIdOf(c), id, input.userIds, input.role))
}
