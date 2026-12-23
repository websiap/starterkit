import { api } from '@/features/alurkerja/api'

/** The account and scopes of the key: to test a connection. */
export const GET = api('read', async (_c, db, caller) => {
  const member = await db.alurkerjaGetMembership(caller.userId)
  return { ok: true, data: { userId: caller.userId, orgRole: member?.orgRole ?? null, scopes: caller.scopes } }
})
