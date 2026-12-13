import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseCatalogItemInput } from '@/features/sapabot/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const existing = await database(c.env).sapabotGetCatalogItem(id)
  if (!existing) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => null)
  const input = parseCatalogItemInput(body)
  if (!input) return c.json({ error: 'Nama produk dan harga wajib diisi dengan benar.' }, 400)
  const item = await database(c.env).sapabotSaveCatalogItem({ ...input, id })
  return c.json({ item })
}

export const DELETE: Handler<Env> = async (c) => {
  const deleted = await database(c.env).sapabotDeleteCatalogItem(c.req.param('id') ?? '')
  if (!deleted) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
