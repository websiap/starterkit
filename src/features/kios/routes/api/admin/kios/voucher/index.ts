import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { forgetStorefront } from '@/features/kios/public-cache'
import { readVoucher } from '@/features/kios/voucher'

/** /admin/voucher: every voucher with its use, and the products a voucher may name. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosListVouchers())

/** Creates a voucher (SPEC 12). */
export const POST: Handler<Env> = async (c) => {
  const input = readVoucher(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 422)
  const saved = await database(c.env).kiosSaveVoucher(null, input.value)
  if (!saved?.ok) return c.json({ error: saved?.error ?? 'Voucher tidak ditemukan.' }, 422)
  forgetStorefront()
  return c.json(saved.value, 201)
}
