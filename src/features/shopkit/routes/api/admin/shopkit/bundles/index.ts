import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseBundle } from '@/features/shopkit/bundle'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Produk > Bundle. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitBundles())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseBundle(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveBundle(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result.bundle, 201)
}
