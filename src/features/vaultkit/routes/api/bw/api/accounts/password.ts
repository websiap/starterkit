import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { CHANGED, newSecret, readSecret, withPassword } from '@/features/vaultkit/account-routes'
import { errorModel } from '@/features/vaultkit/http'

/** Changes the master password: the user key stays, wrapped anew by the client. Every client is signed out. */
export const POST = (c: Context<Env>) => withPassword(c, (body, account) => readSecret(body, account, false), async (account, proof, input) =>
  await database(c.env).vaultkitChangeSecret(account.id, proof, await newSecret(input)) ? c.body(null, 200) : errorModel(c, CHANGED))
