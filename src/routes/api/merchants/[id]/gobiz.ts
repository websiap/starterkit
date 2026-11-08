import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** GET: `{connection}`; null when the merchant has never logged in to GoBiz. */
export const GET: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const connection = id ? await database(c.env).getGobizConnection(c.get('user').id, id) : undefined
  return connection === undefined ? merchantMissing(c) : c.json({ connection })
}

/** PUT {outlet_id}: the outlet this merchant's invoices are paid into. */
export const PUT: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const outletId = (await jsonInput(c))?.outlet_id
  if (typeof outletId !== 'string' || !outletId) return c.json({ error: 'Pilih outlet.' }, 400)
  const result = await database(c.env).chooseGobizOutlet(c.get('user').id, id, outletId)
  if (result === 'missing') return merchantMissing(c)
  if (result === 'not_connected') return c.json({ error: 'Login GoBiz dulu.' }, 409)
  if (result === 'unknown_outlet') return c.json({ error: 'Outlet tidak ada di akun GoBiz ini. Login ulang untuk memuat daftar terbaru.' }, 400)
  return c.json(await database(c.env).getMerchant(c.get('user').id, id))
}

/** DELETE: forgets the GoBiz session and the outlet. */
export const DELETE: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  return id && await database(c.env).disconnectGobiz(c.get('user').id, id) ? c.json({ disconnected: true }) : merchantMissing(c)
}
