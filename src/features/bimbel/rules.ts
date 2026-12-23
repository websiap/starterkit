import { getSetting } from '@/features/settings/read'
import type { RpcContext } from '@/server/plugin'
import { actorOf, allow, waitingSum } from './access'
import { writeAudit } from './audit'
import { rearm } from './autobilling'
import { asRecord, intValue, invalid, moneyValue, text, type BimbelError, type CodePolicy, type PaymentRules, type SavedRules } from './contract'
import { businessToday, saveSetting } from './defaults'

// The options of the dialog `Transfer & denda` (SPEC 3, 6.12). Central admin only. They are hidden settings: this is the only
// place that writes them.

const rulesNow = (sql: SqlStorage): PaymentRules => ({
  verifyTransfers: getSetting(sql, 'bimbel.verifyTransfers'),
  transferInfo: getSetting(sql, 'bimbel.transferInfo'),
  uniqueCode: getSetting(sql, 'bimbel.uniqueCode'),
  uniqueCodePolicy: getSetting(sql, 'bimbel.uniqueCodePolicy') as CodePolicy,
  autoApplyBalance: getSetting(sql, 'bimbel.autoApplyBalance'),
  lateFee: getSetting(sql, 'bimbel.lateFee'),
  graceDays: getSetting(sql, 'bimbel.graceDays'),
})

/** The options, and since when the late fee is on. */
export function paymentRules(sql: SqlStorage, userId: number): PaymentRules & { lateFeeSince: string } | BimbelError {
  return allow(actorOf(sql, userId), 'pusat') ?? { ...rulesNow(sql), lateFeeSince: getSetting(sql, 'bimbel.lateFeeSince') }
}

/**
 * `PaymentRules`: saves all of them. Turning verification off leaves waiting transfers waiting, and says how many. The late
 * fee counts from the day it is turned on, so it never fines old arrears; the alarm follows it.
 */
export async function saveRules(ctx: Pick<RpcContext, 'sql' | 'storage'>, userId: number, value: unknown): Promise<SavedRules | BimbelError> {
  const { sql } = ctx
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = asRecord(value)
  const { verifyTransfers, uniqueCode, uniqueCodePolicy, autoApplyBalance } = input ?? {}
  if (typeof verifyTransfers !== 'boolean' || typeof uniqueCode !== 'boolean' || typeof autoApplyBalance !== 'boolean') return invalid('Pilih aktif atau nonaktif.')
  const transferInfo = text(input?.transferInfo, 300, true)
  if (transferInfo === null) return invalid('Rekening tujuan paling banyak 300 karakter.', { transferInfo: 'Rekening tujuan paling banyak 300 karakter.' })
  if (uniqueCodePolicy !== 'pendapatan' && uniqueCodePolicy !== 'saldo') return invalid('Pilih ke mana uang dari kode unik masuk.')
  if (verifyTransfers && uniqueCode && !transferInfo) return invalid('Isi rekening tujuan dulu.', { transferInfo: 'Isi rekening tujuan dulu.' })
  const lateFee = input?.lateFee === 0 ? 0 : moneyValue(input?.lateFee), graceDays = intValue(input?.graceDays, 0, 60)
  if (lateFee === null) return invalid('Besar denda minimal Rp 1.', { lateFee: 'Besar denda minimal Rp 1.' })
  if (graceDays === null) return invalid('Masa tenggang 0 sampai 60 hari.', { graceDays: 'Masa tenggang 0 sampai 60 hari.' })
  const before = rulesNow(sql)
  const rules: PaymentRules = { verifyTransfers, transferInfo, uniqueCode, uniqueCodePolicy, autoApplyBalance, lateFee, graceDays }
  saveSetting(sql, userId, 'bimbel.verifyTransfers', verifyTransfers)
  saveSetting(sql, userId, 'bimbel.transferInfo', transferInfo)
  saveSetting(sql, userId, 'bimbel.uniqueCode', uniqueCode)
  saveSetting(sql, userId, 'bimbel.uniqueCodePolicy', uniqueCodePolicy)
  saveSetting(sql, userId, 'bimbel.autoApplyBalance', autoApplyBalance)
  saveSetting(sql, userId, 'bimbel.lateFee', lateFee)
  saveSetting(sql, userId, 'bimbel.graceDays', graceDays)
  if (!lateFee !== !before.lateFee) saveSetting(sql, userId, 'bimbel.lateFeeSince', lateFee ? businessToday(sql) : '')
  writeAudit(sql, actor, { action: 'Transfer dan denda diatur', detail: { before, after: rules } })
  await rearm(ctx)
  return { ...rules, waiting: waitingSum(sql, null).count }
}
