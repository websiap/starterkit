import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseProduct } from '@/features/shopkit/contract'
import { can } from '@/features/shopkit/permissions'
import { accessOf, productFor } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Produk > Daftar Produk: search (q), visibility facet, sort, and pages. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListProducts(new URL(c.req.url).search))

/** Tambah Produk. 422 with `errors` by field. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseProduct(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const access = await accessOf(c)
  const result = (await database(c.env).shopkitSaveProduct(c.get('user').id, parsed.value, undefined, can(access, 'product.cost')))!
  return 'errors' in result ? c.json(result, 422) : c.json(result.product, 201)
}
