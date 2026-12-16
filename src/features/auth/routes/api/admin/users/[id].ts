import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { plugins } from '@/server/plugins'
import { t } from '@/locale'

const userId = (id: string) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null

export const PUT: Handler<Env> = async c => {
  const id = c.req.param('id')!
  if (userId(id) === null) return c.json({ error: t('ID tidak valid.') }, 400)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = await database(c.env).updateUser(sessionToken(c), Number(id), input)
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}

export const DELETE: Handler<Env> = async c => {
  const id = userId(c.req.param('id')!)
  if (id === null) return c.json({ error: t('ID tidak valid.') }, 400)
  const result = await database(c.env).deleteUser(sessionToken(c), id)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  // The account's rows are gone; each plugin removes what it keeps elsewhere (R2 objects, other Durable Objects).
  for (const plugin of plugins.active) await plugin.userDeleted?.(c.env, id)
  return c.json(result)
}
