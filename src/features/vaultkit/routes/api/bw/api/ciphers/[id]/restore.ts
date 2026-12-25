import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bearerAccount, cipherResponse, errorModel, unauthorized } from '@/features/vaultkit/http'

// Takes the cipher out of the trash and answers it: clients store the new revision date.
export async function PUT(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const row = await database(c.env).vaultkitTrashCipher(account.id, c.req.param('id')!, false)
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}
