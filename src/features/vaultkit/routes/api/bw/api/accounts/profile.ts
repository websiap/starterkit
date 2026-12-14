import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { bearerAccount, profileResponse, unauthorized } from '@/features/vaultkit/http'

export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  return account ? c.json(profileResponse(account)) : unauthorized(c)
}
