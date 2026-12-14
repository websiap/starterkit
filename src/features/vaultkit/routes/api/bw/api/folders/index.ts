import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString } from '@/features/vaultkit/contract'
import { bearerAccount, errorModel, folderResponse, jsonBody, unauthorized } from '@/features/vaultkit/http'

export async function POST(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const name = (await jsonBody(c))?.name
  if (!isEncString(name)) return errorModel(c, 'Nama folder tidak valid.')
  const row = await database(c.env).vaultkitSaveFolder(account.id, null, name)
  return c.json(folderResponse(row!))
}
