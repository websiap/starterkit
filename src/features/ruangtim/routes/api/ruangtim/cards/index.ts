import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { cardInput } from '../../../../contract-tasks'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ listId, name, index?, memberIds?, labelIds?, dueAt? }`: quick create and the Quick create dialog. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = cardInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateCard(userIdOf(c), input), 201)
}
