import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { profileInput } from '../../../contract'
import { answer, invalid, userIdOf } from '../../../http'

// Who I am, the company, and the rooms I can open: what the /app layout loads once.
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimMe(userIdOf(c)))

/** My name and status line. */
export const PATCH: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = profileInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimUpdateProfile(userIdOf(c), input))
}
