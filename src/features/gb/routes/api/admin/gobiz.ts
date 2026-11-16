import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** GET: the bridge's GoBiz login (`connection`, null before the first login), the chosen outlet and the QRIS payload. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).gbGobizSetup())

/** PUT {outlet_id}: the outlet invoices are paid into. */
export const PUT: Handler<Env> = async (c) => {
  const outletId = (await jsonInput(c))?.outlet_id
  if (typeof outletId !== 'string' || !outletId) return c.json({ error: 'Pilih outlet.' }, 400)
  const db = database(c.env)
  const result = await db.gbChooseGobizOutlet(outletId)
  if (result === 'not_connected') return c.json({ error: 'Login GoBiz dulu.' }, 409)
  if (result === 'unknown_outlet') return c.json({ error: 'Outlet tidak ada di akun GoBiz ini. Login ulang untuk memuat daftar terbaru.' }, 400)
  return c.json(await db.gbGobizSetup())
}

/** DELETE: forgets the GoBiz session and the outlet (the QRIS payload stays). */
export const DELETE: Handler<Env> = async (c) => {
  await database(c.env).gbDisconnectGobiz()
  return c.json({ disconnected: true })
}
