import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { t } from '@/locale'

/** Body: `{ changes: { [key]: value | null }, current_password? }`. `null` resets a key to its default. */
export const PUT: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = await database(c.env).saveSettings(sessionToken(c), c.req.param('section')!, input.changes, input.current_password)
  if ('errors' in result) return c.json({ errors: result.errors }, 422)
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}
