// The plugin's alarm (Durable Object only). Unpaid orders past `expires_at` become Expired and give their stock back;
// orders the buyer has reported a transfer for (Bisa Dikonfirmasi) never expire by themselves: staff check them. The
// alarm also sends Order Akan Expired (Peringatan Expired before the deadline) and Peringatan Belum Dibayar (Kirim
// Pengingat after the order), once each, and delivers mail that is due again after a failed attempt. It wakes at the
// earliest of these; writes that change an order's expiry point it again. Checkout Tertinggal's one reminder rides
// along, and so do writing down groups and prices when a PO List closes (closing itself follows the clock) and its reminders.
import { deliverDue, nextMailDue } from '@/features/mail/server'
import { getSetting } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import { abandonedDue, sendAbandonedReminders } from './abandoned'
import { balanceDue, returnOrderBalance, runBalanceAlarm } from './balance'
import { commissionDue, runCommissionAlarm } from './commissions'
import { queueOrderMail } from './notifications'
import { checkDue, onlineDue } from './online'
import { poDue, settleClosedPo } from './po-list'
import { sendPoReminders } from './po-mail'
import { moveOrderStock } from './orders'
import { pointsDue, runPointsAlarm } from './points'
import { settleOrder } from './settle'
import { invalidateStorefrontCache } from './cache'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'getAlarm' | 'setAlarm' | 'deleteAlarm'>

const EXPIRING = `('unpaid', 'awaiting_shipping_cost')`

const minutes = (sql: SqlStorage, key: 'shopkit.expiryWarning' | 'shopkit.unpaidReminder') => { const v = getSetting(sql, key) as string; return v === 'never' ? null : Number(v) * 60_000 }

/** When the next Order Akan Expired and Peringatan Belum Dibayar are due (ms), or null. */
function remindersDue(sql: SqlStorage): number | null {
  const warn = minutes(sql, 'shopkit.expiryWarning'), remind = minutes(sql, 'shopkit.unpaidReminder')
  const at: (number | null)[] = []
  if (warn !== null) at.push(sql.exec<{ at: number | null }>(`SELECT min(expires_at - ?) AS at FROM shopkit_orders
    WHERE payment_status = 'unpaid' AND expires_at IS NOT NULL AND expiry_warned_at IS NULL`, warn).one().at)
  if (remind !== null) at.push(sql.exec<{ at: number | null }>(`SELECT min(created_at + ?) AS at FROM shopkit_orders
    WHERE payment_status = 'unpaid' AND reminded_at IS NULL`, remind).one().at)
  const known = at.filter((v): v is number => v !== null)
  return known.length ? Math.min(...known) : null
}

/**
 * Sends the reminders due by `now`, in one transaction. A reminder is handled once even when nothing is sent (mail
 * off, template off, an order from before origins were kept), and an expiry warning due before the order existed is
 * skipped: it would come with the invoice.
 */
export function sendReminders(storage: Storage, now: number) {
  const { sql } = storage
  const warn = minutes(sql, 'shopkit.expiryWarning'), remind = minutes(sql, 'shopkit.unpaidReminder')
  storage.transactionSync(() => {
    if (warn !== null) {
      for (const o of sql.exec<{ id: number; number: string; origin: string | null; created_at: number; expires_at: number }>(`SELECT id, number, origin, created_at, expires_at
        FROM shopkit_orders WHERE payment_status = 'unpaid' AND expires_at IS NOT NULL AND expiry_warned_at IS NULL AND expires_at - ? <= ?`, warn, now).toArray()) {
        if (o.origin && o.expires_at - warn > o.created_at && o.expires_at > now) queueOrderMail(sql, 'order_expiring', o.number, { origin: o.origin, actorId: null, email: true })
        sql.exec('UPDATE shopkit_orders SET expiry_warned_at = ? WHERE id = ?', now, o.id)
      }
    }
    if (remind !== null) {
      for (const o of sql.exec<{ id: number; number: string; origin: string | null }>(`SELECT id, number, origin FROM shopkit_orders
        WHERE payment_status = 'unpaid' AND reminded_at IS NULL AND created_at + ? <= ?`, remind, now).toArray()) {
        if (o.origin) queueOrderMail(sql, 'order_unpaid', o.number, { origin: o.origin, actorId: null, email: true })
        sql.exec('UPDATE shopkit_orders SET reminded_at = ? WHERE id = ?', now, o.id)
      }
    }
    sendAbandonedReminders(sql, now)
  })
}

/** Points the alarm at the next expiry, reminder, or mail due, or clears it when nothing is. Shopkit owns the object's alarm. */
export async function scheduleAlarm(storage: Storage) {
  const expiry = storage.sql.exec<{ at: number | null }>(`SELECT min(expires_at) AS at FROM shopkit_orders WHERE payment_status IN ${EXPIRING} AND expires_at IS NOT NULL`).one().at
  const due = [expiry, remindersDue(storage.sql), abandonedDue(storage.sql), onlineDue(storage.sql), poDue(storage.sql), pointsDue(storage.sql), balanceDue(storage.sql), commissionDue(storage.sql), nextMailDue(storage.sql)].filter((v): v is number => v !== null)
  const next = due.length ? Math.min(...due) : null
  const current = await storage.getAlarm()
  if (next === null) { if (current !== null) await storage.deleteAlarm(); return }
  if (current !== next) await storage.setAlarm(next)
}

/** Expires every order due by `now`, in one transaction. Returns how many. */
export function expireDue(storage: Storage, now: number): number {
  const { sql } = storage
  return storage.transactionSync(() => {
    const due = sql.exec<{ id: number; number: string; stock_status: string }>(`SELECT id, number, stock_status FROM shopkit_orders
      WHERE payment_status IN ${EXPIRING} AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at`, now).toArray()
    for (const order of due) {
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'expired', stock_status = 'not_reduced', updated_at = ? WHERE id = ?`, now, order.id)
      sql.exec(`UPDATE shopkit_order_payments SET status = 'rejected' WHERE order_id = ? AND status = 'pending'`, order.id)
      if (order.stock_status === 'reduced') moveOrderStock(sql, order.id, order.number, 1, 'restore')
      sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, NULL, ?)', order.id, 'expired', 'Otomatis: lewat batas waktu bayar', now)
      returnOrderBalance(sql, order.id, 'Otomatis: lewat batas waktu bayar', null, now)
      settleOrder(sql, order.id, now)
    }
    if (due.length > 0) invalidateStorefrontCache(sql)
    return due.length
  })
}

/** The plugin's alarm: overdue online payments (asking Duitku), expiry and reminders in one step under the write lock, then mail delivery (which takes the lock per step). */
export async function runAlarm(ctx: RpcContext) {
  await checkDue(ctx) // first: a payment found now keeps its order from expiring
  await ctx.write(() => {
    const now = Date.now()
    expireDue(ctx.storage, now)
    sendReminders(ctx.storage, now)
    settleClosedPo(ctx.storage, now)
    ctx.storage.transactionSync(() => {
      sendPoReminders(ctx.storage.sql, now)
      runPointsAlarm(ctx.storage.sql, now)
      runBalanceAlarm(ctx.storage.sql, now)
      runCommissionAlarm(ctx.storage.sql, now)
    })
  })
  const due = nextMailDue(ctx.storage.sql)
  if (due !== null && due <= Date.now()) await deliverDue({ storage: ctx.storage, env: ctx.env, write: ctx.write }).catch(() => undefined)
  await ctx.write(() => scheduleAlarm(ctx.storage))
}

/** For write RPC methods that change an order's expiry: point the alarm again before answering. */
export async function rescheduled<T>({ storage }: RpcContext, result: T): Promise<T> {
  await scheduleAlarm(storage)
  return result
}
