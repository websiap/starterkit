import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { isId, parseAliasPatch } from '@/features/mailbox/contract'
import { badRequest, caller, missingAlias } from '@/features/mailbox/http'

export const PATCH: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id)) return missingAlias(c)
  const patch = parseAliasPatch(await jsonInput(c))
  if (!patch) return badRequest(c, 'Kirim label (maks. 60), note (maks. 300), atau enabled (true atau false).')
  const alias = await database(c.env).mailboxUpdateAlias(caller(c), id, patch)
  return alias ? c.json(alias) : missingAlias(c)
}

/** Deletes the alias with all its mail; its files go after the rows. */
export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const keys = isId(id) ? await database(c.env).mailboxDeleteAlias(caller(c), id) : null
  if (keys === null) return missingAlias(c)
  // R2 deletes at most 1000 keys per call.
  for (let i = 0; i < keys.length; i += 1000) await c.env.MAIL.delete(keys.slice(i, i + 1000))
  return c.json({ deleted: true })
}
