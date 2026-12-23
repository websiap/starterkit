import { getSetting } from '@/features/settings/read'
import { actorOf, allow } from './access'
import type { BimbelError, Defaults } from './contract'
import { localDate } from './time'

/** Today in the business time zone. */
export const businessToday = (sql: SqlStorage) => localDate(getSetting(sql, 'bimbel.timezone'))
/** What prorated and instalment amounts are rounded down to, in rupiah. */
export const roundingOf = (sql: SqlStorage) => Number(getSetting(sql, 'bimbel.rounding'))

/** The settings the browser needs, for any account that has a role here. */
export function defaultsOf(sql: SqlStorage, userId: number): Defaults | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat', 'cabang', 'guru')
  if (denied) return denied
  return {
    businessName: getSetting(sql, 'bimbel.businessName'),
    registrationFee: getSetting(sql, 'bimbel.registrationFee'),
    teacherQuota: getSetting(sql, 'bimbel.teacherQuota'),
    weekdays: getSetting(sql, 'bimbel.weekdays').map(Number).sort((a, b) => a - b),
    timezone: getSetting(sql, 'bimbel.timezone'),
    today: businessToday(sql),
    autoBilling: getSetting(sql, 'bimbel.autoBilling'),
    billingDay: getSetting(sql, 'bimbel.billingDay'),
    rounding: roundingOf(sql),
  }
}
