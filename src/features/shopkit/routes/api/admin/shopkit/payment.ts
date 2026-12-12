import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parsePaymentSettings } from '@/features/shopkit/payment'
import { database } from '@/server/db'

/** Pengaturan > Pembayaran: Transfer Bank (accounts, instruksi, kode unik) and Bayar di Tempat. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitPaymentSettings())

export const PUT: Handler<Env> = async (c) => {
  const parsed = parsePaymentSettings(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  return c.json(await database(c.env).shopkitSavePaymentSettings(c.get('user').id, parsed.value))
}
