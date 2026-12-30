import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { invitationInput } from '../../../../contract'
import { answer, invalid, originOf, ownPasswordOf, userIdOf } from '../../../../http'

// Invitations that are still open: all of them for Super User and Administrator, their own for a Manager.
export const GET: Handler<Env> = async c => {
  const result = await database(c.env).ruangtimListInvitations(userIdOf(c))
  return Array.isArray(result) ? c.json(result) : answer(c, result)
}

/** `{ text, role, roomIds, current_password? }` (the acting admin's own, for `role: 'admin'`): one line per person. Answers the new links (shown once) and the skipped lines. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = invitationInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateInvitations(userIdOf(c), ownPasswordOf(c, body), originOf(c), input), 201)
}
