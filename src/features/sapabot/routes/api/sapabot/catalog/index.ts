import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseCatalogItemInput } from '@/features/sapabot/contract'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sapabotListCatalog(false)
  return c.json({ items })
}

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parseCatalogItemInput(body)
  if (!input) return c.json({ error: 'Nama produk dan harga wajib diisi dengan benar.' }, 400)
  const item = await database(c.env).sapabotSaveCatalogItem(input)
  return c.json({ item }, 201)
}
