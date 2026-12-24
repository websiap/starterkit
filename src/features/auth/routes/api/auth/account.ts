import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionCookie, sessionToken } from '@/features/auth/http'
import { plugins } from '@/server/plugins'
import { t } from '@/locale'

/** Deletes the signed-in account (ProjectConfig `deleteOwnAccount`; 404 without it). Body: `DeleteAccountInput`. */
export const DELETE: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = await database(c.env).authDeleteAccount(sessionToken(c), input)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  sessionCookie(c, '', true)
  // The account is gone and nobody can ask again: one plugin that fails must not stop the others, or read as "not deleted".
  for (const plugin of plugins.active) {
    try { await plugin.userDeleted?.(c.env, result.id) } catch (error) { console.error(`userDeleted of plugin ${plugin.name} failed for account ${result.id}.`, error) }
  }
  return c.json({ success: true })
}
