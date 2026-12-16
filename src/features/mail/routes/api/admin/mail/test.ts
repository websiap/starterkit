import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { t } from '@/locale'

/** `{ to }`: sends a test message with the saved SMTP settings. Answers the server's error when it fails. */
export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = await database(c.env).mailSendTest(sessionToken(c), input.to)
  return 'error' in result ? c.json({ error: result.error, transcript: result.transcript }, result.status) : c.json(result)
}
