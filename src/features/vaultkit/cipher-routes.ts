import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString } from './contract'
import { bearerAccount, cipherData, cipherResponse, errorModel, jsonBody, unauthorized } from './http'

// Shared by the cipher routes: create (`id` null) or replace one cipher from the client's JSON.
export async function saveCipher(c: Context<Env>, id: string | null, unwrap = false) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  let body = await jsonBody(c)
  if (unwrap && body?.cipher && typeof body.cipher === 'object') body = body.cipher as Record<string, unknown>
  if (!body || !isEncString(body.name) || typeof body.type !== 'number') return errorModel(c, 'Item tidak valid.')
  if (body.organizationId) return errorModel(c, 'Organisasi belum didukung.')
  const folderId = typeof body.folderId === 'string' && body.folderId ? body.folderId : null
  const row = await database(c.env).vaultkitSaveCipher(account.id, id, folderId, cipherData(body))
  return row ? c.json(cipherResponse(row)) : errorModel(c, 'Item tidak ditemukan.', 404)
}
