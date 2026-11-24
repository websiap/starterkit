import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { actorOf, allow } from './access'
import { writeAudit } from './audit'
import { generateFor, recordRun } from './billing'
import { asRecord, invalid, type AutoBillingSettings, type BimbelError } from './contract'
import { localDate, monthOf, sameDayNextMonth, yearOf, zonedInstant } from './time'

// Automatic monthly bills (SPEC 6.2): on the chosen day of the month at 00:10 in the business timezone, the plugin's
// alarm generates the current month's bills for every active branch, then schedules the next month's run.

const RUN_AT = 10 // minutes after midnight
const system = { userId: 0, username: 'sistem' }

/** Whether this month's bills were generated for all branches (by hand or by the alarm). */
const alreadyRun = (sql: SqlStorage, year: number, month: number) =>
  sql.exec('SELECT 1 FROM bimbel_billing_runs WHERE year = ? AND month = ? AND branch_id IS NULL LIMIT 1', year, month).toArray().length > 0

/**
 * When the next run is due, in ms since epoch, or null when automatic billing is off: this month's day when it has not
 * passed and this month has not been generated yet, else next month's.
 */
export function nextRunAt(sql: SqlStorage, now: number = Date.now()): number | null {
  if (!getSetting(sql, 'bimbel.autoBilling')) return null
  const timeZone = getSetting(sql, 'bimbel.timezone')
  const day = getSetting(sql, 'bimbel.billingDay')
  const today = localDate(timeZone, new Date(now))
  const thisMonth = zonedInstant(timeZone, `${today.slice(0, 8)}${String(day).padStart(2, '0')}`, RUN_AT)
  if (thisMonth > now && !alreadyRun(sql, yearOf(today), monthOf(today))) return thisMonth
  return zonedInstant(timeZone, sameDayNextMonth(today, day), RUN_AT)
}

export async function reschedule(ctx: Pick<RpcContext, 'sql' | 'storage'>): Promise<number | null> {
  const at = nextRunAt(ctx.sql)
  if (at === null) await ctx.storage.deleteAlarm()
  else await ctx.storage.setAlarm(at)
  return at
}

/** Arms the alarm after a deploy or a restore (`init` may not write, so the first write does it). Does nothing when one is set. */
export async function ensureAlarm(ctx: Pick<RpcContext, 'sql' | 'storage'>): Promise<void> {
  if (await ctx.storage.getAlarm() !== null) return
  const at = nextRunAt(ctx.sql)
  if (at !== null) await ctx.storage.setAlarm(at)
}

/** The Durable Object's alarm: generate the current month once, then schedule the next run. */
export async function alarm(ctx: RpcContext): Promise<void> {
  if (getSetting(ctx.sql, 'bimbel.autoBilling')) {
    const today = localDate(getSetting(ctx.sql, 'bimbel.timezone'))
    const year = yearOf(today); const month = monthOf(today)
    if (!alreadyRun(ctx.sql, year, month)) {
      await ctx.write(() => {
        const result = generateFor(ctx.sql, null, year, month)
        recordRun(ctx.sql, year, month, null, 'auto', result.created)
        writeAudit(ctx.sql, system, { action: 'Tagihan otomatis', detail: { year, month, created: result.created, existing: result.existing, noTariff: result.noTariff.length } })
      })
    }
  }
  await reschedule(ctx)
}

export async function billingSettings(ctx: Pick<RpcContext, 'sql' | 'storage'>, userId: number): Promise<AutoBillingSettings | BimbelError> {
  const denied = allow(actorOf(ctx.sql, userId), 'pusat')
  if (denied) return denied
  const at = await ctx.storage.getAlarm()
  return { autoBilling: getSetting(ctx.sql, 'bimbel.autoBilling'), billingDay: getSetting(ctx.sql, 'bimbel.billingDay'), nextRun: at === null ? null : new Date(at).toISOString() }
}

/** `{ autoBilling, billingDay }`: saves both and reschedules (or clears) the alarm. Central admin only. */
export async function saveBillingSettings(ctx: Pick<RpcContext, 'sql' | 'storage'>, userId: number, value: unknown): Promise<AutoBillingSettings | BimbelError> {
  const actor = actorOf(ctx.sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = asRecord(value)
  const day = input?.billingDay
  if (typeof input?.autoBilling !== 'boolean') return invalid('Pilih aktif atau nonaktif.')
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 28) return invalid('Tanggal tagihan harus 1 sampai 28.')
  const save = (key: string, saved: unknown) => ctx.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(saved), userId)
  save('bimbel.autoBilling', input.autoBilling)
  save('bimbel.billingDay', day)
  writeAudit(ctx.sql, actor, { action: 'Tagihan otomatis diatur', detail: { autoBilling: input.autoBilling, billingDay: day } })
  const at = await reschedule(ctx)
  return { autoBilling: input.autoBilling, billingDay: day, nextRun: at === null ? null : new Date(at).toISOString() }
}

