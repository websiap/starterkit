import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isCfId } from '@/features/cf/contract'
import { database } from '@/server/db'

/** A Worker's details, read live from Cloudflare (the detail sheet). */
export const GET: Handler<Env> = async (c) => {
  const account = c.req.param('account'), name = c.req.param('name')
  if (!isCfId(account) || !name || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) return c.json({ error: 'Worker tidak ditemukan di akun ini.' }, 404)
  const result = await database(c.env).cfworkersDetail(account, name)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  const { ok: _ok, ...detail } = result
  return c.json(detail)
}
