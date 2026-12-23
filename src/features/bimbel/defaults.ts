import type { SettingValues } from '@/features/settings/define'
import { getSetting } from '@/features/settings/read'
import { actorOf, allow } from './access'
import type { BimbelError, Defaults } from './contract'
import { localDate } from './time'

/** Today in the business time zone. */
export const businessToday = (sql: SqlStorage) => localDate(getSetting(sql, 'bimbel.timezone'))
/** What prorated and instalment amounts are rounded down to, in rupiah. */
export const roundingOf = (sql: SqlStorage) => Number(getSetting(sql, 'bimbel.rounding'))

/** Whether sending a bill gives it a unique code: codes only help somebody who checks the bank statement. */
export const codesOn = (sql: SqlStorage) => getSetting(sql, 'bimbel.verifyTransfers') && getSetting(sql, 'bimbel.uniqueCode')

/** Writes a hidden setting. The caller checked the value: the starter's settings API refuses these keys. */
export const saveSetting = <K extends keyof SettingValues & `bimbel.${string}`>(sql: SqlStorage, userId: number, key: K, value: SettingValues[K]) =>
  void sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), userId)

/** The settings the browser needs, for any account that has a role here. */
export function defaultsOf(sql: SqlStorage, userId: number): Defaults | BimbelError {
  const denied = allow(actorOf(sql, userId), 'pusat', 'cabang', 'guru')
  if (denied) return denied
  return {
    businessName: getSetting(sql, 'bimbel.businessName'),
    teacherQuota: getSetting(sql, 'bimbel.teacherQuota'),
    weekdays: getSetting(sql, 'bimbel.weekdays').map(Number).sort((a, b) => a - b),
    timezone: getSetting(sql, 'bimbel.timezone'),
    today: businessToday(sql),
    autoBilling: getSetting(sql, 'bimbel.autoBilling'),
    billingDay: getSetting(sql, 'bimbel.billingDay'),
    rounding: roundingOf(sql),
    verifyTransfers: getSetting(sql, 'bimbel.verifyTransfers'),
    uniqueCode: codesOn(sql),
    transferInfo: getSetting(sql, 'bimbel.transferInfo'),
  }
}
