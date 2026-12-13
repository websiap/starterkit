import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseResellerGroup } from '@/features/shopkit/customer'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const parsed = parseResellerGroup(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = id === null ? null : await database(c.env).shopkitSaveResellerGroup(parsed.value, id)
  if (!result) return notFound(c, 'Grup reseller')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Deletes the group: members become ordinary customers, products drop its prices. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const result = id === null ? null : await database(c.env).shopkitDeleteResellerGroup(id)
  return result ? c.json(result) : notFound(c, 'Grup reseller')
}
