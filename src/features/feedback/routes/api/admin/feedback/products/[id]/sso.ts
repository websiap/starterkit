import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { parseSsoSecret } from '@/features/feedback/contract'
import { bad, idParam, invalidId, productMissing, ssoSecretKey } from '@/features/feedback/http'

/**
 * `{ secret }` sets the product's SSO secret (null turns SSO off). Write-only: no route returns it. Stored encrypted
 * with SETTINGS_KEY, bound to the product, like the starter's secret settings.
 */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const parsed = parseSsoSecret((await jsonInput(c))?.secret)
  if ('error' in parsed) return bad(c, parsed.error)
  if (parsed.secret !== null && !settingsKeyUsable(c.env.SETTINGS_KEY)) return c.json({ error: 'SETTINGS_KEY belum diatur di server.' }, 503)
  const encrypted = parsed.secret === null ? null : await encryptSecret(c.env.SETTINGS_KEY, ssoSecretKey(id), parsed.secret)
  return await database(c.env).feedbackSetSsoSecret(id, encrypted) ? c.json({ sso_configured: encrypted !== null }) : productMissing(c)
}
