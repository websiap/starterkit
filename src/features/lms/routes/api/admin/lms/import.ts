import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseBundle } from '@/features/lms/contract'
import { body } from '@/features/lms/http'
import { database } from '@/server/db'

/** The one-time import from the old site (scripts/lms-import.ts): every course, enrollment and completion in one write. */
export const POST: Handler<Env> = async (c) => {
  const bundle = parseBundle(await body(c))
  if (typeof bundle === 'string') return c.json({ error: bundle }, 400)
  const result = await database(c.env).lmsImportBundle(bundle)
  return 'error' in result ? c.json(result, 409) : c.json(result, 201)
}
