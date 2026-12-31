import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseBalanceSettingsPayload } from '@/features/shopkit/balance-contract'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Apps > Saldo Pelanggan: settings and total held (shown even while off). */
export const GET: Handler<Env> = async (c) => {
  return c.json(await database(c.env).shopkitBalanceSettings())
}

/** Switches Saldo Pelanggan on/off and updates Masa berlaku saldo (1–60 months) and partial checkout toggle. Off keeps all existing balances and stops expiry. */
export const PUT: Handler<Env> = async (c) => {
  const parsed = parseBalanceSettingsPayload(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return c.json(await database(c.env).shopkitSaveBalanceSettings(
    c.get('user').id,
    parsed.value.enabled,
    parsed.value.months,
    new URL(c.req.url).origin,
    parsed.value.allowPartial,
  ))
}
