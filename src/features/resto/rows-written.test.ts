import { describe, expect, it } from 'vitest'
import { closeBill } from './closure'
import { advanceItems, transition } from './fulfillment'
import { addItem } from './items'
import { saveOrder, startOrder } from './orders'
import { settleBill } from './settlement'
import { inStorage } from './test-helpers'
import { key, table, tea, world } from './test-world'

// The Free Plan allows 100,000 rows written a day, so rows per order decide how many orders a day an outlet can take on
// it. An index, a trigger, or a log row on the order path costs one or more rows per line and works in every other test.

/** One order of three lines, cooked in two kitchen steps, delivered line by line, paid in cash, and closed: 112 rows. */
const LIMIT = 120

describe('rows written by one order', () => {
  it('stays within what the Free Plan figure in docs/resto/PLAN.md assumes', async () => {
    const w = await world()
    const t = await table(w, 'M1')

    const written = await inStorage((storage) => {
      const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
      const sql = new Proxy(storage.sql, {
        get: (target, name) => name !== 'exec' ? Reflect.get(target, name, target) : (query: string, ...params: SqlStorageValue[]) => {
          const cursor = target.exec(query, ...params)
          cursors.push(cursor)
          return cursor
        },
      })
      const metered = { sql, transactionSync: <T>(run: () => T) => storage.transactionSync(run) }
      const ok = <T extends object>(result: T) => {
        if ('error' in result) throw new Error(String(result.error))
        return result as Exclude<T, { error: unknown }>
      }
      const cashier = w.staff.cashier.id
      const boss = w.boss.id
      const rice = { productId: w.rice, qty: 1, modifierIds: [], note: '' }

      const { bill } = ok(startOrder(metered, cashier, w.a, { key: key(), serviceType: 'DINE_IN', tableId: t.id, customerName: '', item: tea(w) }))
      ok(addItem(metered, cashier, w.a, bill.id, rice))
      ok(addItem(metered, cashier, w.a, bill.id, tea(w)))
      const saved = ok(saveOrder(metered, cashier, w.a, bill.id, {})).bill
      const kitchen = saved.items.filter(i => i.status === 'SENT')
      expect(kitchen).toHaveLength(2) // the teas; the rice needs no kitchen and is ready at once
      ok(advanceItems(metered, boss, w.a, { to: 'IN_PREP', items: kitchen.map(i => ({ id: i.id, from: 'SENT' })) }))
      ok(advanceItems(metered, boss, w.a, { to: 'READY', items: kitchen.map(i => ({ id: i.id, from: 'IN_PREP' })) }))
      for (const item of saved.items) ok(transition(metered, boss, w.a, item.id, { from: 'READY', to: 'DELIVERED', reason: null }))
      const amount = sql.exec<{ total: number }>('SELECT SUM(unit_price * qty) AS total FROM resto_bill_items WHERE bill_id = ?', bill.id).one().total
      ok(settleBill(metered, cashier, w.a, bill.id, { key: key(), payments: [{ method: 'CASH', amount }] }))
      ok(closeBill(metered, cashier, w.a, bill.id, {}))

      return cursors.reduce((sum, cursor) => sum + cursor.rowsWritten, 0)
    })

    expect(written).toBeGreaterThan(50) // the meter sees the writes
    expect(written).toBeLessThanOrEqual(LIMIT)
  })
})
