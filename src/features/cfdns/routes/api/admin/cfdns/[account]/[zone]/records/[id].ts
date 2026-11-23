import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isCfId } from '@/features/cf/contract'
import { parseRecordInput } from '@/features/cfdns/contract'
import { database } from '@/server/db'
import { zonePath } from './index'

const target = (c: Context<Env>) => {
  const path = zonePath(c), id = c.req.param('id')
  return path && isCfId(id) ? { ...path, id } : null
}
const notFound = (c: Context<Env>) => c.json({ error: 'Record tidak ditemukan.' }, 404)

export const PATCH: Handler<Env> = async (c) => {
  const t = target(c)
  if (!t) return notFound(c)
  const input = parseRecordInput(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).cfdnsWrite(t.account, t.zone, t.id, input)
  return result.ok ? c.json(result.record) : c.json({ error: result.error }, result.status)
}

export const DELETE: Handler<Env> = async (c) => {
  const t = target(c)
  if (!t) return notFound(c)
  const result = await database(c.env).cfdnsWrite(t.account, t.zone, t.id, null)
  return result.ok ? c.json({ deleted: true }) : c.json({ error: result.error }, result.status)
}
