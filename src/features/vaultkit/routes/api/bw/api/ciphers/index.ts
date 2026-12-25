import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { changeMany, listOf, saveCipher } from '@/features/vaultkit/cipher-routes'
import { bearerAccount, unauthorized } from '@/features/vaultkit/http'

export { ITEM_UPLOAD as upload } from '@/features/vaultkit/http'

export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  return account ? c.json(listOf((await database(c.env).vaultkitVault(account.id)).ciphers)) : unauthorized(c)
}
export const POST = (c: Context<Env>) => saveCipher(c, null)
/** Deletes many for good. */
export const DELETE = (c: Context<Env>) => changeMany(c, () => 'delete')
