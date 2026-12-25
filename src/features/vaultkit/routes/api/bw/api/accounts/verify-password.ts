import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { withPassword } from '@/features/vaultkit/account-routes'

// A client asks this before it shows a guarded item or exports. No password policies: there are no organizations.
export const POST = (c: Context<Env>) => withPassword(c, () => null, async account => {
  await database(c.env).vaultkitProofPassed(account.id)
  return c.json({ object: 'masterPasswordPolicy' })
})
