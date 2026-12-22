// PO List after payment opens (Durable Object only): an unpaid partner's extension and what staff did about them, and
// the orders in the way of cancelling a product or a period, or of finishing one. Nothing here happens by itself.
import { getSetting } from '@/features/settings/server'
import type { FieldErrors } from './contract'
import { dateLabel } from './format'
import { paymentAction } from './order-admin'
import { PO_ACTION_LABELS, PO_PAY_LABELS, poDeadline, poPhase, type PoFollow, type PoRecap } from './po'
import { MISSING, OFF, poListOn, rowOf, timed, type PoFailure } from './po-admin'
import { poRecap } from './po-list'
import { planReminders } from './po-mail'
import { dayIn } from './report'
import type { Table } from './table-file'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
const conflict = (error: string, orders?: string[]): PoFailure => ({ status: 409, error, ...(orders ? { orders } : {}) })

const PO_ORDERS = `shopkit_orders o JOIN shopkit_order_items i ON i.order_id = o.id JOIN shopkit_po_entries e ON e.id = i.po_entry_id JOIN shopkit_po_items t ON t.id = e.item_id`

/** A period's orders whose payment is not settled yet. */
export const waitingOrders = (sql: SqlStorage, periodId: number) => sql.exec<{ number: string }>(`SELECT DISTINCT o.number FROM ${PO_ORDERS}
  WHERE t.period_id = ? AND o.payment_status IN ('unpaid', 'awaiting_shipping_cost', 'confirmable', 'processing') ORDER BY o.id`, periodId).toArray().map((o) => o.number)

/**
 * Cancels a product (`productId`) or the whole period (null): rejects its unpaid orders, so what else they held goes
 * back to the partners' lists, then runs `cancel`, all in one write (its email also covers the rejected orders). Refused while money is on its way or not given back.
 */
export function cancelInPayment(storage: Storage, actorId: number, periodId: number, productId: number | null, reason: string, cancel: () => void): PoFailure | null {
  const { sql } = storage
  const orders = sql.exec<{ number: string; payment_status: string; owed: number; paying: number }>(`SELECT o.number, o.payment_status, sum(i.refund_amount IS NULL) AS owed,
      EXISTS (SELECT 1 FROM shopkit_online_payments p WHERE p.order_id = o.id AND p.status = 'pending' AND p.payment_url <> '') AS paying
    FROM ${PO_ORDERS} WHERE t.period_id = ?1 AND (?2 IS NULL OR t.product_id = ?2)
      AND o.payment_status NOT IN ('failed', 'rejected', 'cancelled', 'expired', 'refunded') GROUP BY o.id ORDER BY o.id`, periodId, productId).toArray()
  const unpaid = orders.filter((o) => o.payment_status === 'unpaid' || o.payment_status === 'awaiting_shipping_cost')
  const pending = [...unpaid.filter((o) => o.paying), ...orders.filter((o) => o.payment_status === 'confirmable' || o.payment_status === 'processing')]
  if (pending.length) return conflict('Ada order yang pembayarannya sedang diproses. Selesaikan dulu.', pending.map((o) => o.number))
  const paid = orders.filter((o) => !unpaid.includes(o) && o.owed > 0)
  if (paid.length) return conflict(productId === null ? 'Ada order lunas yang belum direfund. Refund dulu.' : 'Ada order lunas dengan produk ini yang belum direfund. Refund produknya dulu di halaman order.', paid.map((o) => o.number))
  storage.transactionSync(() => {
    for (const o of unpaid) {
      const result = paymentAction(storage, actorId, o.number, { action: 'reject', reason: reason.slice(0, 500) })
      if (!result || !('ok' in result)) throw new Error(`Order ${o.number} could not be rejected`)
    }
    cancel()
  })
  return null
}

/** Staff extend one partner's deadline, or note what they did about an unpaid one. Moving a group changes their prices from now on. */
export function followPo(storage: Storage, actorId: number, code: string, input: PoFollow, now = Date.now()): PoRecap | FieldErrors | PoFailure {
  const { sql } = storage
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  const phase = poPhase(timed(row), now)
  const recap = poRecap(sql, code, now)
  if ('error' in recap) return recap
  const partner = recap.partners.find((p) => p.id === input.memberId)
  if (!partner) return { status: 404, error: 'Reseller tidak ditemukan di periode ini.' }
  const note = (kind: string, label: string, reason: string) => sql.exec('INSERT INTO shopkit_po_events (member_id, kind, label, from_qty, to_qty, reason, actor_id, at) VALUES (?, ?, ?, 0, 0, ?, ?, ?)',
    input.memberId, kind, label, reason, actorId, now)

  if (input.action === 'extend') {
    if (phase !== 'payment') return conflict('Batas bayar hanya bisa diperpanjang selama masa bayar.')
    if (partner.status === null || partner.status === 'paid') return conflict('Reseller ini tidak punya tagihan.')
    const today = dayIn(now, getSetting(sql, 'shopkit.timezone') as string), current = poDeadline(row.pay_until, null)!
    if (input.payUntil < today || input.payUntil <= current) return { errors: { payUntil: `Pilih tanggal setelah ${dateLabel(input.payUntil < today && today > current ? today : current)}.` } }
    storage.transactionSync(() => {
      sql.exec(`UPDATE shopkit_po_members SET pay_until = ?, action = NULL, action_note = '', action_by = NULL, action_at = NULL WHERE id = ?`, input.payUntil, input.memberId)
      planReminders(sql, row, now)
      note('extend', `Batas bayar diperpanjang sampai ${dateLabel(input.payUntil)}`, '')
    })
    return poRecap(sql, code, now)
  }
  if (!partner.late) return conflict('Tindakan bisa dicatat setelah batas bayar dan masa tenggangnya lewat.')
  let label: string = PO_ACTION_LABELS[input.action]
  let groupId: number | null | undefined
  if (input.action === 'move') {
    const group = sql.exec<{ name: string }>('SELECT name FROM shopkit_reseller_groups WHERE id = ?', input.groupId).toArray()[0]
    if (!group) return { errors: { groupId: 'Grup ini sudah tidak ada.' } }
    groupId = input.groupId
    label = `Dipindah ke grup ${group.name}`
  } else if (input.action === 'remove') groupId = null
  if (groupId !== undefined && partner.customer === null) return conflict('Data pelanggan ini sudah dihapus.')
  storage.transactionSync(() => {
    if (groupId !== undefined) sql.exec('UPDATE shopkit_customers SET reseller_group_id = ?, updated_at = ? WHERE code = ?', groupId, now, partner.customer)
    sql.exec('UPDATE shopkit_po_members SET action = ?, action_note = ?, action_by = ?, action_at = ? WHERE id = ?', input.action, input.note, actorId, now, input.memberId)
    note('staff', label, input.note)
  })
  return poRecap(sql, code, now)
}

/** The recap as a file: one row per product on each partner's list. */
export function poTable(sql: SqlStorage, code: string): { name: string; table: Table } | PoFailure {
  const recap = poRecap(sql, code)
  if ('error' in recap) return recap
  const { period, partners } = recap
  return { name: period.name, table: {
    header: ['Reseller', 'Kode Pelanggan', 'Grup', 'Produk', 'Variasi', 'Komitmen', 'Lunas', 'Masih Dibutuhkan', 'Produk Dibatalkan', 'Status Reseller', 'Batas Bayar', 'Tindakan', 'Catatan'],
    rows: partners.flatMap((p) => p.entries.map((e) => [p.name, p.customer ?? '', p.group, e.name, e.variant, e.qty, e.paid, e.wanted, e.cancelled ? 'Ya' : '',
      period.status !== 'payment' && period.status !== 'finished' ? '' : p.status === null ? '' : PO_PAY_LABELS[p.status], poDeadline(period.payUntil, p.extended) ?? '',
      p.action ? PO_ACTION_LABELS[p.action.kind] : p.overdue ? 'Bisa ditindak' : '', p.action?.note ?? ''])),
  } }
}
