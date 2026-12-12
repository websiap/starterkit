import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCatalog } from '@/features/shopkit/catalog'
import { database } from '@/server/db'

/** Produk > Katalog. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListCatalogs())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseCatalog(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveCatalog(parsed.value))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
