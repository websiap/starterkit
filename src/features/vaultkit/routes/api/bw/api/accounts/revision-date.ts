import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { bearerAccount, unauthorized } from '@/features/vaultkit/http'

// Milliseconds since the epoch of the account's last change; clients sync when it moves.
export async function GET(c: Context<Env>) {
  const account = await bearerAccount(c)
  return account ? c.json(Date.parse(account.revision_date)) : unauthorized(c)
}
