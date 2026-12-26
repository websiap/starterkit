import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { FLASH_MESSAGES } from '@/features/kios/flash'
import { idOf, invalidId } from '@/features/kios/http'
import { forgetStorefront } from '@/features/kios/public-cache'

/** "Hentikan flash sale" (SPEC 17): ends the product's sale now and answers the product. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const product = await database(c.env).kiosStopFlashSale(id)
  if (product === null) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  if (!product) return c.json({ error: FLASH_MESSAGES.none }, 409)
  forgetStorefront()
  return c.json(product)
}
