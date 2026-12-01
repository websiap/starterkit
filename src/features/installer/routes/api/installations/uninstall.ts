import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { BEARER, rateLimited } from '../../../relay'
import { uninstall } from '../../../uninstall'

// POST /api/installations/uninstall {id, kit} with the member's Cloudflare token: deletes one of their recorded apps
// from Cloudflare (uninstall.ts), then its record. The record stays when the Worker could not be deleted.
export const POST: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return c.json({ error: 'Hubungkan akun Cloudflare terlebih dahulu.' }, 401)
  const input = await jsonInput(c)
  const id = input?.id
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || typeof input?.kit !== 'boolean') return c.json({ error: 'Data tidak valid.' }, 400)
  const userId = c.get('user').id
  const db = database(c.env)
  const app = (await db.installerListInstallations(userId)).find(entry => entry.id === id)
  if (!app) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const result = await uninstall(authorization, app.account_id, app.worker_name, input.kit)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  await db.installerForgetInstallation(userId, id)
  return c.json(result)
}
