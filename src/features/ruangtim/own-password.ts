// The acting admin's own password, typed again for a change that opens an admin account (the starter's setting
// `auth.confirmAdminChanges`, README "An open admin session is not enough"). Runs inside the Durable Object.
import { administrator, confirmAdmin, sessionHash } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import type { Failure } from './contract'
import { isFailure, type Storage } from './scope'

/** The session that acts (its cookie's token), and the password its owner typed again (`current_password`). */
export type OwnPassword = { token: string | null; password: unknown }

const needsPassword: Failure = { error: 'Isi kata sandimu untuk melanjutkan.', status: 400 }

/**
 * `check` reads everything a change depends on: it refuses, or answers a plan that says whether the change opens an
 * admin account. When it does and the setting is on, the acting admin's own password is checked here (wrong ones
 * count per session with the starter's). Returns the check to run again inside the transaction that writes, with
 * nothing awaited in between: it also refuses when the session ended or the password became needed meanwhile.
 */
export async function confirmPlan<P extends { opensAdmin: boolean }>(storage: Storage, pepper: string, own: OwnPassword, check: () => P | Failure): Promise<(() => P | Failure) | Failure> {
  const asks = (plan: P) => plan.opensAdmin && getSetting(storage.sql, 'auth.confirmAdminChanges')
  const first = storage.transactionSync(check)
  if (isFailure(first)) return first
  if (!asks(first)) {
    return () => {
      const plan = check()
      return !isFailure(plan) && asks(plan) ? needsPassword : plan
    }
  }
  const hash = await sessionHash(own.token)
  const refused = await confirmAdmin(storage, pepper, hash, own.password)
  if (refused) return refused
  return () => {
    const actor = administrator(storage.sql, hash)
    return 'error' in actor ? actor : check()
  }
}
