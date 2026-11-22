import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isCfId } from '@/features/cf/contract'
import { database } from '@/server/db'

/** Queues one account (`{ account }`) or every account (`{}`) for a sync, which starts at once in the background. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const account = input?.account
  if (account !== undefined && (typeof account !== 'string' || !isCfId(account))) return c.json({ error: 'Akun tidak valid.' }, 400)
  return c.json({ queued: await database(c.env).cfSync(account ?? null) })
}
