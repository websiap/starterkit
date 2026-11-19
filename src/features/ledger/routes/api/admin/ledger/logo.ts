import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseLogo } from '@/features/ledger/profile'

/** `{ dataUrl }`: replaces the business logo (a PNG, JPEG, or WebP data URL), or removes it with null (admin only, by path). */
export const PUT: Handler<Env> = async (c) => {
  const input = parseLogo(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return c.json(await database(c.env).ledgerSetLogo(c.get('user').id, input))
}
