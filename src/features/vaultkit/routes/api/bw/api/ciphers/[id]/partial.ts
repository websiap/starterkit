import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { camelKeys } from '@/features/vaultkit/cipher-routes'
import { bearerAccount, cipherResponse, errorModel, jsonBody, unauthorized } from '@/features/vaultkit/http'

/** Changes the folder and the favourite mark only; a value that is not sent stays. */
export async function PUT(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const { folderId, favorite } = camelKeys(await jsonBody(c) ?? {}) as Record<string, unknown>
  if (folderId !== undefined && folderId !== null && typeof folderId !== 'string' || favorite !== undefined && typeof favorite !== 'boolean') return errorModel(c, 'Isi permintaan tidak valid.')
  const row = await database(c.env).vaultkitPartialCipher(account.id, c.req.param('id')!, { ...(folderId === undefined ? {} : { folderId: folderId || null }), ...(favorite === undefined ? {} : { favorite }) })
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}
export const POST = PUT
