import { getSetting } from '@/features/settings/read'
import { forbidden, type Me, type ReceiptSchool, type Role, type SchoolpayError } from './contract'
import { demoState, hasYear, onboardingDone } from './onboarding'
import { localDate } from './time'

// Runs inside the Durable Object. The browser's session hint only hides menu entries: every RPC method resolves the
// actor again from the user id, and a record outside the actor's reach answers like a missing one (404).

export type Actor = { userId: number; username: string; role: Role | null }

/** Bendahara: an active core admin. Kasir: an active member with a `schoolpay_staff` row. Wali: an active member linked to a student. Else no role. */
export function actorOf(sql: SqlStorage, userId: number): Actor {
  const user = sql.exec<{ username: string; role: string; active: number }>('SELECT username, role, active FROM users WHERE id = ?', userId).toArray()[0]
  const none: Actor = { userId, username: user?.username ?? '', role: null }
  if (!user || user.active !== 1) return none
  if (user.role === 'admin') return { ...none, role: 'bendahara' }
  const staff = sql.exec('SELECT 1 FROM schoolpay_staff WHERE user_id = ?', userId).toArray().length > 0
  if (staff) return { ...none, role: 'kasir' }
  const guardian = sql.exec('SELECT 1 FROM schoolpay_guardians WHERE user_id = ? LIMIT 1', userId).toArray().length > 0
  return guardian ? { ...none, role: 'wali' } : none
}

/** The actor when their role is one of `roles`, else a 403 error. */
export function allow(sql: SqlStorage, userId: number, ...roles: Role[]): Actor | SchoolpayError {
  const actor = actorOf(sql, userId)
  return actor.role && roles.includes(actor.role) ? actor : forbidden
}

/** What `GET /api/schoolpay/me` returns. */
export function meOf(sql: SqlStorage, userId: number): Me {
  const username = sql.exec<{ username: string }>('SELECT username FROM users WHERE id = ?', userId).toArray()[0]?.username ?? ''
  const role = actorOf(sql, userId).role
  const ready = hasYear(sql)
  return {
    role, today: today(sql), username, school: schoolOf(sql), ready,
    demo: role ? demoState(sql) : null, onboarding: role === 'bendahara' && !onboardingDone(sql),
  }
}

/** Today in the school's timezone. */
export const today = (sql: SqlStorage) => localDate(getSetting(sql, 'schoolpay.timezone'))

/** The school's name, address and receipt footer, for receipts and savings slips. */
export const schoolOf = (sql: SqlStorage): ReceiptSchool => ({
  schoolName: getSetting(sql, 'schoolpay.schoolName'), schoolAddress: getSetting(sql, 'schoolpay.schoolAddress'), footer: getSetting(sql, 'schoolpay.receiptFooter'),
  demo: demoState(sql) !== null,
})
