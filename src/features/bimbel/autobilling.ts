import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { actorOf, allow } from './access'
import { writeAudit } from './audit'
import { saveSetting } from './defaults'
import { generateFor, recordRun } from './invoices'
import { asRecord, invalid, type AutoBillingSettings, type BimbelError } from './contract'
import { issueLateFees } from './latefees'
import { addDays, localDate, monthOf, sameDayNextMonth, yearOf, zonedInstant } from './time'

// The one alarm of the plugin, at 00:10 in the business timezone. Automatic monthly invoices (SPEC 6.4): on the chosen day
// of the month it issues the current month's invoices for every active branch. The late fee (SPEC 6.13): every night while
// that is on. Turning one of them on or off never moves the other.

const RUN_AT = 10 // minutes after midnight
const system = { userId: 0, username: 'sistem' }

/** Whether this month was generated for all branches (by hand or by the alarm). */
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

/** Every night, while the late fee is on. */
function nextLateFeeAt(sql: SqlStorage, now: number): number | null {
  if (!getSetting(sql, 'bimbel.lateFee')) return null
  const timeZone = getSetting(sql, 'bimbel.timezone'), today = localDate(timeZone, new Date(now))
  const tonight = zonedInstant(timeZone, today, RUN_AT)
  return tonight > now ? tonight : zonedInstant(timeZone, addDays(today, 1), RUN_AT)
}

/**
 * When the next billing run is due, or null when it is off. The object has one alarm and the late fee wakes it every night,
 * so the alarm's own time does not say this. It is kept next to the alarm, outside the database: like the alarm it is not
 * in a backup, and is worked out again after a restore.
 */
const BILLING_AT = 'bimbel:billingAt'
type Context = Pick<RpcContext, 'sql' | 'storage'>
async function billingAt({ sql, storage }: Context): Promise<number | null> {
  if (!getSetting(sql, 'bimbel.autoBilling')) return null
  const kept = await storage.get<number | null>(BILLING_AT)
  // Nothing kept: an alarm that is set comes from the version before the late fee, so it is for billing.
  return (kept === undefined ? await storage.getAlarm() : kept) ?? nextRunAt(sql)
}

/** Sets the one alarm to whichever comes first: the billing run, or tonight's late fees. */
async function arm(ctx: Context, billing: number | null) {
  await ctx.storage.put(BILLING_AT, billing)
  const times = [billing, nextLateFeeAt(ctx.sql, Date.now())].filter(at => at !== null)
  if (times.length) await ctx.storage.setAlarm(Math.min(...times))
  else await ctx.storage.deleteAlarm()
}

/** After the late fee was changed: the billing run stays when it is, also one that is due right now. */
export const rearm = async (ctx: Context) => arm(ctx, await billingAt(ctx))

/** Arms the alarm after a deploy or a restore (`init` may not write, so the first write does it). Does nothing when one is set. */
export async function ensureAlarm(ctx: Context): Promise<void> {
  if (await ctx.storage.getAlarm() === null) await rearm(ctx)
}

/** The Durable Object's alarm: generate the current month once when its day has come, issue late fees, then set the next time. */
export async function alarm(ctx: RpcContext): Promise<void> {
  const { sql } = ctx
  // The same for the alarm that is running now, which `getAlarm` no longer returns.
  const first = await ctx.storage.get(BILLING_AT) === undefined && getSetting(sql, 'bimbel.autoBilling')
  const due = first ? Date.now() : await billingAt(ctx)
  const billing = due !== null && due <= Date.now()
  if (billing) {
    const today = localDate(getSetting(sql, 'bimbel.timezone'))
    const year = yearOf(today); const month = monthOf(today)
    if (!alreadyRun(sql, year, month)) {
      await ctx.write(() => {
        const result = generateFor(sql, null, year, month)
        recordRun(sql, year, month, null, 'auto', result.created)
        writeAudit(sql, system, { action: 'Tagihan otomatis', detail: { year, month, created: result.created, existing: result.existing, noPrice: result.noPrice.length } })
      })
    }
  }
  if (getSetting(sql, 'bimbel.lateFee')) {
    await ctx.write(() => {
      const created = issueLateFees(sql)
      if (created) writeAudit(sql, system, { action: 'Denda terbit', detail: { created } })
    })
  }
  await arm(ctx, billing ? nextRunAt(sql) : due)
}

const isoOf = (at: number | null) => at === null ? null : new Date(at).toISOString()

export async function billingSettings(ctx: Context, userId: number): Promise<AutoBillingSettings | BimbelError> {
  const denied = allow(actorOf(ctx.sql, userId), 'pusat')
  if (denied) return denied
  return { autoBilling: getSetting(ctx.sql, 'bimbel.autoBilling'), billingDay: getSetting(ctx.sql, 'bimbel.billingDay'), nextRun: isoOf(await billingAt(ctx)) }
}

/** `{ autoBilling, billingDay }`: saves both and works out the next run; the late fee keeps its own. Central admin only. */
export async function saveBillingSettings(ctx: Context, userId: number, value: unknown): Promise<AutoBillingSettings | BimbelError> {
  const actor = actorOf(ctx.sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = asRecord(value)
  const day = input?.billingDay
  if (typeof input?.autoBilling !== 'boolean') return invalid('Pilih aktif atau nonaktif.')
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 28) return invalid('Tanggal tagihan harus 1 sampai 28.')
  saveSetting(ctx.sql, userId, 'bimbel.autoBilling', input.autoBilling)
  saveSetting(ctx.sql, userId, 'bimbel.billingDay', day)
  writeAudit(ctx.sql, actor, { action: 'Tagihan otomatis diatur', detail: { autoBilling: input.autoBilling, billingDay: day } })
  const at = nextRunAt(ctx.sql)
  await arm(ctx, at)
  return { autoBilling: input.autoBilling, billingDay: day, nextRun: isoOf(at) }
}

