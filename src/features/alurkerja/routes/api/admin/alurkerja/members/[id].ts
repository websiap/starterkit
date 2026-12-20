import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseOrgRole, parsePositiveId } from '@/features/alurkerja/contract'

export const PATCH: Handler<Env> = async (c) => {
  const targetId = parsePositiveId(c.req.param('id'))
  if (!targetId) return c.json({ error: 'Pengguna tidak ditemukan.' }, 404)
  const orgRole = parseOrgRole(await jsonInput(c))
  if (!orgRole) return c.json({ error: 'Peran organisasi tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaSetMemberRole(targetId, orgRole)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
