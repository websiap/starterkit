import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString } from '@/features/vaultkit/contract'
import { bearerAccount, bearerOf, errorModel, folderResponse, jsonBody, unauthorized } from '@/features/vaultkit/http'

export async function PUT(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const name = (await jsonBody(c))?.name
  if (!isEncString(name)) return errorModel(c, 'Nama folder tidak valid.')
  const row = await database(c.env).vaultkitSaveFolder(bearerOf(account), c.req.param('id')!, name)
  if (row === 'signed-out') return unauthorized(c)
  return row && row !== 'full' ? c.json(folderResponse(row)) : errorModel(c, 'Folder tidak ditemukan.', 404)
}

export async function DELETE(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  return await database(c.env).vaultkitDeleteFolder(account.id, c.req.param('id')!) ? c.body(null, 200) : errorModel(c, 'Folder tidak ditemukan.', 404)
}
