import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { FULL, importInput } from '@/features/vaultkit/cipher-routes'
import { MAX_IMPORT_BYTES } from '@/features/vaultkit/contract'
import { bearerAccount, bearerOf, errorModel, limitedBody, tooLarge, unauthorized } from '@/features/vaultkit/http'

export { ITEM_UPLOAD as upload } from '@/features/vaultkit/http'

/** `bw import` and the apps' import: every folder and item, or nothing. */
export async function POST(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = await limitedBody(c, MAX_IMPORT_BYTES)
  if (body === 'too-large') return tooLarge(c)
  const input = importInput(body)
  if (typeof input === 'string') return errorModel(c, input)
  const result = await database(c.env).vaultkitImport(bearerOf(account), input)
  return result === 'signed-out' ? unauthorized(c) : result === 'full' ? errorModel(c, FULL) : c.body(null, 200)
}
