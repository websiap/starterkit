// Order expiry (Durable Object only): unpaid orders past `expires_at` become Expired and give their stock back. The
// plugin's alarm wakes at the next order due; writes that change an order's expiry point it again. Orders the buyer
// has reported a transfer for (Bisa Dikonfirmasi) never expire by themselves: staff check them.
import type { RpcContext } from '@/server/plugin'
import { moveOrderStock } from './orders'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'getAlarm' | 'setAlarm' | 'deleteAlarm'>

const EXPIRING = `('unpaid', 'awaiting_shipping_cost')`

/** Points the alarm at the next order to expire, or clears it when none will. Shopkit owns the object's alarm. */
export async function scheduleAlarm(storage: Storage) {
  const next = storage.sql.exec<{ at: number | null }>(`SELECT min(expires_at) AS at FROM shopkit_orders WHERE payment_status IN ${EXPIRING} AND expires_at IS NOT NULL`).one().at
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
    }
    return due.length
  })
}

/** The plugin's alarm: one step under the write lock. */
export async function runAlarm(ctx: RpcContext) {
  await ctx.write(async () => {
    expireDue(ctx.storage, Date.now())
    await scheduleAlarm(ctx.storage)
  })
}

/** For write RPC methods that change an order's expiry: point the alarm again before answering. */
export async function rescheduled<T>({ storage }: RpcContext, result: T): Promise<T> {
  await scheduleAlarm(storage)
  return result
}
