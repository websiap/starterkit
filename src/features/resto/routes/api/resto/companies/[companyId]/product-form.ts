import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseId } from '@/features/resto/contract'
import { badId, ids, reply } from '@/features/resto/http'

/** `?productId=` (optional): the product form's data, with every outlet of the company and its stations. Company admins. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  const raw = c.req.query('productId')
  const productId = raw === undefined ? null : parseId(raw)
  if (!p || (raw !== undefined && productId === null)) return badId(c)
  return reply(c, await database(c.env).restoProductForm(c.get('user').id, p.companyId, productId))
}

/** Body `{ productId?, name, description?, categoryId?, modifiers, outlets }`: saves the product and its outlet entries in one transaction. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoSaveProduct(c.get('user').id, p.companyId, input)
  return reply(c, result, 'error' in result || (input as { productId?: unknown }).productId != null ? 200 : 201)
}
