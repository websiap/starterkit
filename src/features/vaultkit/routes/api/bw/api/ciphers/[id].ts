import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { saveCipher } from '@/features/vaultkit/cipher-routes'
import { bearerAccount, cipherResponse, errorModel, unauthorized } from '@/features/vaultkit/http'

export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const row = await database(c.env).vaultkitCipher(account.id, c.req.param('id')!)
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}

export const PUT = (c: Context<Env>) => saveCipher(c, c.req.param('id')!)
export const POST = PUT

/** Deletes for good (the trash is `PUT /ciphers/:id/delete`). */
export async function DELETE(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  return await database(c.env).vaultkitDeleteCipher(account.id, c.req.param('id')!) === 'ok' ? c.body(null, 200) : errorModel(c, 'Item tidak ditemukan.', 404)
}
export { ITEM_UPLOAD as upload } from '@/features/vaultkit/http'
