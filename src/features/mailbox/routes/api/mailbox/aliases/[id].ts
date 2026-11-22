import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { deleteObjects } from '@/features/mailbox/files'
import { jsonInput } from '@/features/auth/http'
import { isId, parseAliasPatch } from '@/features/mailbox/contract'
import { badRequest, caller, forbidden, missingAlias } from '@/features/mailbox/http'

export const PATCH: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id)) return missingAlias(c)
  const patch = parseAliasPatch(await jsonInput(c))
  if (!patch) return badRequest(c, 'Kirim label (maks. 60), note (maks. 300), atau enabled (true atau false).')
  const alias = await database(c.env).mailboxUpdateAlias(caller(c), id, patch)
  if (alias === 'forbidden') return forbidden(c)
  return alias ? c.json(alias) : missingAlias(c)
}

/** Deletes the alias with all its mail; its files go after the rows. */
export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const keys = isId(id) ? await database(c.env).mailboxDeleteAlias(caller(c), id) : null
  if (keys === 'forbidden') return forbidden(c)
  if (keys === null) return missingAlias(c)
  await deleteObjects(c.env.MAIL, keys)
  return c.json({ deleted: true })
}
