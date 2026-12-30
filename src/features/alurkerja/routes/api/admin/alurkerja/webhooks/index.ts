import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { parseWebhookInput } from '@/features/alurkerja/contract-automation'
import { newToken, WEBHOOK_SECRET } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).alurkerjaListWebhooks())

/** Adds a webhook. The secret that signs its deliveries is in this answer only: it is stored encrypted. */
export const POST: Handler<Env> = async (c) => {
  const input = parseWebhookInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  if (!settingsKeyUsable(c.env.SETTINGS_KEY)) return c.json({ error: 'Kunci rahasia aplikasi (SETTINGS_KEY) belum dipasang di server. Minta pemasang aplikasi untuk mengisinya.' }, 500)
  const secret = newToken()
  const result = await database(c.env).alurkerjaSaveWebhook(c.get('user').id, input.data, { secret: await encryptSecret(c.env.SETTINGS_KEY, WEBHOOK_SECRET, secret) })
  return result.ok ? c.json({ webhook: result.data, secret }, 201) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
