import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { bankInput } from '@/features/donations/contract'

// The payout bank account: changing it asks for the password again.
export const PUT: Handler<Env> = async (c) => {
  const input = bankInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama bank, nomor rekening (angka), nama pemilik, dan kata sandi Anda.' }, 400)
  const profile = await database(c.env).donationsSaveMyBank(c.get('user').id, input)
  if ('error' in profile) return c.json({ error: profile.error }, profile.status)
  return c.json({ profile })
}
