import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bearerAccount, bearerOf, errorModel, jsonBody, unauthorized } from '@/features/vaultkit/http'

// Clients name the user key after login (key id backfill); the id is recorded once.
export async function POST(c: Context<Env>) {
  const account = await bearerAccount(c)
  if (!account) return unauthorized(c)
  const body = await jsonBody(c)
  const userKeyId = body?.userKeyId ?? body?.UserKeyId
  if (typeof userKeyId !== 'string' || !/^[0-9a-f]{32}$/.test(userKeyId)) return errorModel(c, 'userKeyId tidak valid.')
  const set = await database(c.env).vaultkitSetUserKeyId(bearerOf(account), userKeyId)
  return set === 'signed-out' ? unauthorized(c) : set ? c.body(null, 200) : errorModel(c, 'User key id sudah diisi.')
}
