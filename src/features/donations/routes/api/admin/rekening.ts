import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The manual-transfer bank accounts (INVENTORY 6.1). Administrator only.
export const GET: Handler<Env> = async (c) => {
  const accounts = await database(c.env).donationsPaymentAccounts(c.get('user').id)
  if ('error' in accounts) return c.json({ error: accounts.error }, accounts.status)
  return c.json({ accounts })
}

// Adds an account: `{ label, number, holder, active? }`.
export const POST: Handler<Env> = async (c) => {
  const accounts = await database(c.env).donationsSavePaymentAccount(c.get('user').id, null, await c.req.json().catch(() => null))
  if ('error' in accounts) return c.json({ error: accounts.error }, accounts.status)
  return c.json({ accounts })
}
