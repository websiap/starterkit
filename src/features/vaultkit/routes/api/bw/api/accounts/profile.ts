import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bearerAccount, errorModel, jsonBody, profileResponse, unauthorized } from '@/features/vaultkit/http'

export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  return account ? c.json(profileResponse(account)) : unauthorized(c)
}

/** Only the name: a password hint is not kept. */
export async function PUT(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = await jsonBody(c)
  const name = body?.name ?? body?.Name ?? ''
  if (typeof name !== 'string' || name.length > 100) return errorModel(c, 'Nama paling panjang 100 karakter.')
  await database(c.env).vaultkitSetName(account.id, name.trim())
  return c.json(profileResponse({ ...account, name: name.trim() }))
}
export const POST = PUT
