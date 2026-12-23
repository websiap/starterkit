import { getSetting } from '@/features/settings/read'
import { actorOf, allow, waitingSum } from './access'
import { writeAudit } from './audit'
import { asRecord, invalid, text, type BimbelError, type PaymentRules, type SavedRules } from './contract'
import { saveSetting } from './defaults'

// The options of the dialog `Transfer & denda` (SPEC 3, 6.12). Central admin only. They are hidden settings: this is the only
// place that writes them.

const rulesNow = (sql: SqlStorage): PaymentRules => ({
  verifyTransfers: getSetting(sql, 'bimbel.verifyTransfers'),
  transferInfo: getSetting(sql, 'bimbel.transferInfo'),
  autoApplyBalance: getSetting(sql, 'bimbel.autoApplyBalance'),
})

export function paymentRules(sql: SqlStorage, userId: number): PaymentRules | BimbelError {
  return allow(actorOf(sql, userId), 'pusat') ?? rulesNow(sql)
}

/** `PaymentRules`: saves all of them. Turning verification off leaves waiting transfers waiting, and says how many. */
export function saveRules(sql: SqlStorage, userId: number, value: unknown): SavedRules | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const input = asRecord(value)
  const { verifyTransfers, autoApplyBalance } = input ?? {}
  if (typeof verifyTransfers !== 'boolean' || typeof autoApplyBalance !== 'boolean') return invalid('Pilih aktif atau nonaktif.')
  const transferInfo = text(input?.transferInfo, 300, true)
  if (transferInfo === null) return invalid('Rekening tujuan paling banyak 300 karakter.', { transferInfo: 'Rekening tujuan paling banyak 300 karakter.' })
  const before = rulesNow(sql)
  const rules: PaymentRules = { verifyTransfers, transferInfo, autoApplyBalance }
  saveSetting(sql, userId, 'bimbel.verifyTransfers', verifyTransfers)
  saveSetting(sql, userId, 'bimbel.transferInfo', transferInfo)
  saveSetting(sql, userId, 'bimbel.autoApplyBalance', autoApplyBalance)
  writeAudit(sql, actor, { action: 'Transfer dan denda diatur', detail: { before, after: rules } })
  return { ...rules, waiting: waitingSum(sql, null).count }
}
