import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { roomInput } from '../../../../contract-tasks'
import { answer, invalid, userIdOf } from '../../../../http'

/** Every room I can see, for Semua ruang. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimListRooms(userIdOf(c)))

/** `{ name, kind, description, color, template, memberIds }`: Manager and above. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = roomInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateRoom(userIdOf(c), input), 201)
}
