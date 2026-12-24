import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { plugins } from '@/server/plugins'
import { jsonInput, sessionCookie, sessionToken } from '@/features/auth/http'
import type { DeletedAccount } from '../../../../contract'
import { withdraw } from '../../../../revoke'

// POST /api/installer/account/delete {id, word, password?, permissions?}: deletes the signed-in account (account.ts), then
// asks Cloudflare to withdraw `permissions`, the OAuth tokens of this tab. They pass through: never stored or logged.
export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const permissions = input.permissions ?? []
  if (!Array.isArray(permissions) || permissions.length > 5 || !permissions.every(token => typeof token === 'string' && token.length > 0 && token.length <= 4096)) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).installerDeleteOwnAccount(sessionToken(c), { id: input.id, word: input.word, password: input.password })
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  sessionCookie(c, '', true)
  // The account is gone: what fails from here on must not read as if it were not.
  for (const plugin of plugins.active) await plugin.userDeleted?.(c.env, result.id)?.catch(error => console.error(`userDeleted of ${plugin.name} failed.`, error))
  return c.json({ success: true, withdrawn: await withdraw(c.env.CF_OAUTH_CLIENT_ID, permissions) } satisfies DeletedAccount)
}
