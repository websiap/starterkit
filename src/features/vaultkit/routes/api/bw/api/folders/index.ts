import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { FULL } from '@/features/vaultkit/cipher-routes'
import { isEncString } from '@/features/vaultkit/contract'
import { bearerAccount, bearerOf, errorModel, folderResponse, jsonBody, unauthorized } from '@/features/vaultkit/http'

export async function POST(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const name = (await jsonBody(c))?.name
  if (!isEncString(name)) return errorModel(c, 'Nama folder tidak valid.')
  const row = await database(c.env).vaultkitSaveFolder(bearerOf(account), null, name)
  if (row === 'signed-out') return unauthorized(c)
  return row === null || row === 'full' ? errorModel(c, FULL) : c.json(folderResponse(row))
}
