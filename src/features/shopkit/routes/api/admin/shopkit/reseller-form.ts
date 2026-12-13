import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { parseSignupForm } from '@/features/shopkit/reseller-signup'
import { database } from '@/server/db'

/** The Pendaftaran Reseller page's settings. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitResellerForm())

export const PUT: Handler<Env> = async (c) => {
  const parsed = parseSignupForm(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const saved = await database(c.env).shopkitSaveResellerForm(parsed.value)
  return 'errors' in saved ? c.json(saved, 422) : c.json(saved)
}
