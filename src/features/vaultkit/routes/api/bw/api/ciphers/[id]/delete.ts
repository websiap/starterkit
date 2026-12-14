import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bearerAccount, errorModel, unauthorized } from '@/features/vaultkit/http'

// Moves the cipher to the trash.
export async function PUT(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  return await database(c.env).vaultkitDeleteCipher(account.id, c.req.param('id')!, true) ? c.body(null, 200) : errorModel(c, 'Item tidak ditemukan.', 404)
}
