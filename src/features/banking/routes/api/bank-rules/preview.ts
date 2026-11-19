import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseBankRule } from '@/features/banking/contract'

/** A rule's account, direction, and conditions → `{ total, lines }`: the lines still new that it would catch. Writes nothing. */
export const POST: Handler<Env> = async (c) => {
  const input = parseBankRule(await jsonInput(c), { preview: true })
  if ('error' in input) return c.json(input, 400)
  return c.json(await database(c.env).bankingPreviewRule(input))
}
