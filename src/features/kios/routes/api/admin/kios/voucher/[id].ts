import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idOf, invalidId } from '@/features/kios/http'
import { forgetStorefront } from '@/features/kios/public-cache'
import { readVoucher } from '@/features/kios/voucher'

const missing = (c: Context<Env>) => c.json({ error: 'Voucher tidak ditemukan.' }, 404)

/** Changes a voucher. */
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const input = readVoucher(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 422)
  const saved = await database(c.env).kiosSaveVoucher(id, input.value)
  if (!saved) return missing(c)
  if (!saved.ok) return c.json({ error: saved.error }, 422)
  forgetStorefront()
  return c.json(saved.value)
}

/** Deletes a voucher; its orders keep the code. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  if (!(await database(c.env).kiosDeleteVoucher(id))) return missing(c)
  forgetStorefront()
  return c.json({ ok: true })
}
