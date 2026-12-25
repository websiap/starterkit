import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { CHANGED, withPassword } from '@/features/vaultkit/account-routes'
import { errorModel } from '@/features/vaultkit/http'

/** Deletes every item and folder of the account for good. */
export const POST = (c: Context<Env>) => withPassword(c, () => c.req.query('organizationId') ? 'Organisasi belum didukung.' : null, async (account, proof) =>
  await database(c.env).vaultkitPurge(account.id, proof) ? c.body(null, 200) : errorModel(c, CHANGED))
