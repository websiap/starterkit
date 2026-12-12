import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAdzan } from '@/features/mizwala/contract'
import { reply } from '@/features/mizwala/http'

/** `{ subuh, other }`: the adzan file of each slot, or null for none. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseAdzan(await jsonInput(c))
  if (!input) return c.json({ error: 'Pilihan file adzan tidak valid.' }, 400)
  return reply(c, await database(c.env).mizwalaSetAdzan(input), 'File tidak ditemukan.')
}
