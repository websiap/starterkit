import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { isId, parseLabel } from '@/features/mailbox/contract'
import { badRequest, caller, missingLabel } from '@/features/mailbox/http'
import { LABEL_RULE } from './index'

export const PATCH: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!isId(id)) return missingLabel(c)
  const patch = parseLabel(await jsonInput(c), true)
  if (!patch) return badRequest(c, LABEL_RULE)
  const label = await database(c.env).mailboxUpdateLabel(caller(c), id, patch)
  if (label === 'taken') return c.json({ error: 'Label itu sudah ada.' }, 409)
  return label ? c.json(label) : missingLabel(c)
}

/** Deletes the label; its emails stay. */
export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  return isId(id) && await database(c.env).mailboxDeleteLabel(caller(c), id) ? c.json({ deleted: true }) : missingLabel(c)
}
