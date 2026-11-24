import { getSetting } from '@/features/settings/read'
import { actorOf, allow } from './access'
import type { BimbelError, Defaults } from './contract'
import { localDate } from './time'

/** The settings the browser needs, for any account that has a role here. */
export function defaultsOf(sql: SqlStorage, userId: number): Defaults | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat', 'cabang', 'guru')
  if (denied) return denied
  const timezone = getSetting(sql, 'bimbel.timezone')
  return {
    businessName: getSetting(sql, 'bimbel.businessName'),
    registrationFee: getSetting(sql, 'bimbel.registrationFee'),
    teacherQuota: getSetting(sql, 'bimbel.teacherQuota'),
    weekdays: getSetting(sql, 'bimbel.weekdays').map(Number).sort((a, b) => a - b),
    timezone,
    today: localDate(timezone),
    autoBilling: getSetting(sql, 'bimbel.autoBilling'),
    billingDay: getSetting(sql, 'bimbel.billingDay'),
  }
}
