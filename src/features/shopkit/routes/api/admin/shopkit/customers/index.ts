import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCustomer } from '@/features/shopkit/customer'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Daftar Pelanggan: `type=` tabs, search, paging. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListCustomers(new URL(c.req.url).search))

/** Tambah Pelanggan. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseCustomer(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveCustomer(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
