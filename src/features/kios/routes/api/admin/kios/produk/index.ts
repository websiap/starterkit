import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, idOf, pageMissing } from '@/features/kios/http'
import { productInput } from '@/features/kios/product-input'

/** Adds a digital product and its block at the end of a page: `{ pageId, ...product, showFrom, showUntil }`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const pageId = idOf(body?.pageId)
  if (pageId === null) return pageMissing(c)
  const input = await productInput(c.env, body)
  if (!input.ok) return c.json({ error: input.error }, 422)
  return answer(c, await database(c.env).kiosAddProduct(pageId, input.value), pageMissing, 201)
}
