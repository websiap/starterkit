import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseSetup } from '@/features/vaultkit/contract'
import { hashPassword } from '@/features/vaultkit/crypto'
import { jsonBody } from '@/features/vaultkit/http'

const REFUSED = {
  exists: ['Brankas akun ini sudah aktif.', 409],
  taken: ['Email akun ini sudah dipakai brankas lama. Hubungi admin.', 409],
  'no-email': ['Akun ini belum punya email.', 400],
} as const

// /app/vault turns the signed-in account's vault on with keys its browser made from the master password.
export async function POST(c: Context<Env>) {
  const input = parseSetup(await jsonBody(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).vaultkitSetup(c.get('user').id, { ...input, passwordHash: await hashPassword(input.passwordHash) })
  if (result !== 'ok') return c.json({ error: REFUSED[result][0] }, REFUSED[result][1])
  return c.json({ ok: true })
}
