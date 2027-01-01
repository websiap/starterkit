import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseAffiliatePage } from '@/features/shopkit/affiliate-contract'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Anggota: list members (bank numbers always masked, bankOwner omitted). */
export const GET: Handler<Env> = async (c) => {
  const page = parseAffiliatePage(c.req.query('page'))
  const status = c.req.query('status') ?? 'all'
  const q = c.req.query('q') ?? ''
  return c.json(await database(c.env).shopkitListAffiliates({ status, q, page }, false))
}

/** Staff Jadikan Afiliasi: adds a Bisa Login customer with status `pending_terms`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { customerCode?: unknown } | null
  const code = typeof body?.customerCode === 'string' && CUSTOMER_CODE.test(body.customerCode) ? body.customerCode : null
  if (!code) return invalidRequest(c)
  const result = await database(c.env).shopkitAddAffiliateByStaff(c.get('user').id, code)
  if (!result) return notFound(c, 'Pelanggan')
  return 'ok' in result ? c.json(result, 201) : c.json({ error: result.error }, result.status)
}
