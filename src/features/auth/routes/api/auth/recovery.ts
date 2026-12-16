import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput } from '@/features/auth/http'
import { t } from '@/locale'

// Admin recovery, only while the Worker has an ADMIN_RECOVERY_CODE secret (otherwise 404). `{ code }` lists the active
// admins the code may recover; `{ code, id, name?, password }` recovers one. Public, like every /api/auth route.
export const POST: Handler<Env> = async c => {
  if (!c.env.ADMIN_RECOVERY_CODE) return c.json({ error: t('Tidak ditemukan.') }, 404)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const db = database(c.env)
  const result = 'id' in input
    ? await db.authRecover(input.code, clientKey(c), { id: input.id, name: input.name, password: input.password })
    : await db.authRecoveryAdmins(input.code, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result, 200, { 'Cache-Control': 'no-store' })
}
