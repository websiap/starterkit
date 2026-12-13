import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseSpecTable } from '@/features/shopkit/spec'
import { database } from '@/server/db'

/** Spesifikasi Produk: every table, with how many products show it. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListSpecTables())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseSpecTable(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveSpecTable(parsed.value)
  return result && 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
