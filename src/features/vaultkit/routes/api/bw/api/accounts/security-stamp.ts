import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { CHANGED, withPassword } from '@/features/vaultkit/account-routes'
import { errorModel } from '@/features/vaultkit/http'

/** "Deauthorize sessions": signs every client out. */
export const POST = (c: Context<Env>) => withPassword(c, () => null, async (account, proof) =>
  await database(c.env).vaultkitChangeStamp(account.id, proof) ? c.body(null, 200) : errorModel(c, CHANGED))
