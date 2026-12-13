import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseDraft } from '@/features/shopkit/draft'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Daftar Draft, newest change first. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListDrafts())

/** Buat Draft. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseDraft(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveDraft(c.get('user').id, parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
