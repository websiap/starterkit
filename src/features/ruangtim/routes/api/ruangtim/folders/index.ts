import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { folderInput } from '../../../../contract-comm'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ roomId, parentId?, name }`. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = folderInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateFolder(userIdOf(c), input), 201)
}
