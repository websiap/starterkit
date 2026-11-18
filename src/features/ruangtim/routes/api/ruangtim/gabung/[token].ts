import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { answer, invalid } from '../../../../http'

// The invitation page (/gabung/<token>): the person is not signed in yet.
export const access = 'public'

export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimPreviewInvitation(c.req.param('token')!))

/** `{ fullName, password }`: creates the account. The page then signs in through /api/auth/login. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  return answer(c, await database(c.env).ruangtimAcceptInvitation(c.req.param('token')!, body.fullName, body.password), 201)
}
