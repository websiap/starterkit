import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { parsePage } from '@/features/shopkit/page'
import { database } from '@/server/db'

/** Tampilan > Halaman Tambahan. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitPages())

export const POST: Handler<Env> = async (c) => {
  const parsed = parsePage(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSavePage(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result.page, 201)
}
