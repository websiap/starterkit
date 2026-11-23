import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isCfId } from '@/features/cf/contract'
import { parseRecordInput } from '@/features/cfdns/contract'
import { database } from '@/server/db'

/** The account and zone of the path, or null when either is not a Cloudflare ID. */
export const zonePath = (c: Context<Env>) => {
  const account = c.req.param('account'), zone = c.req.param('zone')
  return isCfId(account) && isCfId(zone) ? { account, zone } : null
}
const notFound = (c: Context<Env>) => c.json({ error: 'Domain tidak ditemukan di akun ini.' }, 404)

/** The zone's records, live from Cloudflare. */
export const GET: Handler<Env> = async (c) => {
  const path = zonePath(c)
  if (!path) return notFound(c)
  const result = await database(c.env).cfdnsList(path.account, path.zone)
  return result.ok ? c.json({ zone: result.zone, records: result.records, canEdit: result.canEdit }) : c.json({ error: result.error }, result.status)
}

export const POST: Handler<Env> = async (c) => {
  const path = zonePath(c)
  if (!path) return notFound(c)
  const input = parseRecordInput(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).cfdnsWrite(path.account, path.zone, null, input)
  return result.ok ? c.json(result.record, 201) : c.json({ error: result.error }, result.status)
}
