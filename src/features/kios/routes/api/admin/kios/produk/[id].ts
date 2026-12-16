import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, idOf, invalidId } from '@/features/kios/http'
import { productInput } from '@/features/kios/product-input'

const missing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)

/** A product for the form. */
export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const product = await database(c.env).kiosGetProduct(id)
  return product ? c.json(product) : missing(c)
}

/** Saves a product and its block's show window. */
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const input = await productInput(c.env, await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 422)
  return answer(c, await database(c.env).kiosUpdateProduct(id, input.value), missing)
}
