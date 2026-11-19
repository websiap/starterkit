import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'

/** `?from=&to=&account=`: the general ledger of the period, of every account with something or of one. */
export const GET: Handler<Env> = async (c) => {
  const search = new URL(c.req.url).searchParams
  const period = parsePeriod(search)
  if ('error' in period) return c.json(period, 400)
  const account = search.get('account')
  if (account !== null && !/^[1-9]\d{0,15}$/.test(account)) return c.json({ error: 'Akun tidak valid.', field: 'account' }, 400)
  return c.json(await database(c.env).ledgerGeneralLedger(period, account === null ? null : Number(account)))
}
