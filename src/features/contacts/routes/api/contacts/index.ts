import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseContact } from '@/features/contacts/contract'

/** Contacts: `?q=&kind=&status=&sort=&page=&size=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).contactsList(new URL(c.req.url).search, null))

export const POST: Handler<Env> = async (c) => {
  const input = parseContact(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).contactsCreate(c.get('user').id, input), 201)
}
