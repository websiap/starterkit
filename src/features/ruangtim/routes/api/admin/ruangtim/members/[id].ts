import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { plugins } from '@/server/plugins'
import { memberChange } from '../../../../../contract'
import { answer, idParam, invalid, ownPasswordOf, userIdOf } from '../../../../../http'

/** `{ role, current_password? }` or `{ active }`. The password is the acting admin's own, to make somebody Administrator. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Orang tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = memberChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeMember(userIdOf(c), ownPasswordOf(c, body), id, change))
}

/** Removes the account; what the person wrote stays. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Orang tidak ditemukan.' }, 404)
  const result = await database(c.env).ruangtimRemoveMember(userIdOf(c), id)
  if ('error' in result) return answer(c, result)
  // Each plugin removes what it keeps outside the database for this account (R2 objects).
  for (const plugin of plugins.active) await plugin.userDeleted?.(c.env, id)
  return c.json(result)
}
