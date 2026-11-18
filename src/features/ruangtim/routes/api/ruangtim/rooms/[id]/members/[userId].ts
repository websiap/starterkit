import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { roomMemberChange } from '../../../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../../../http'

const missing = { error: 'Orang ini bukan anggota ruang.' }

/** `{ role }`: the room role (null: back to the company role). */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  const target = idParam(c, 'userId')
  if (!id || !target) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = roomMemberChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeRoomMember(userIdOf(c), id, target, change.role))
}

/** Takes the person out of the room (or lets me leave it). */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  const target = idParam(c, 'userId')
  if (!id || !target) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimRemoveRoomMember(userIdOf(c), id, target))
}
