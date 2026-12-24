import { describe, expect, it } from 'vitest'
import { listBills } from './bills'
import { outletHasUnfinishedWork } from './blockers'
import { occupiedTables, releaseTable } from './closure'
import { outletReport, outletTransactions } from './reports'
import { currentShift } from './shifts'
import { inStorage } from './test-helpers'
import { bill, table, world } from './test-world'

// The Free Plan allows 5M rows read a day, and the screens repeat these reads all day long. Their cost must follow the
// work still open, never the outlet's history: a query that scans closed bills works in every other test and then
// uses up the quota after some weeks of sales.

const HISTORY = 1000
/** Far above what the reads need on a nearly empty outlet, far below one row per closed bill. */
const LIMIT = 100

describe('rows read with a long history', () => {
  it('does not grow with closed bills', async () => {
    const w = await world()
    const t = await table(w, 'M1')
    const open = await bill(w, { tableId: t.id })
    const cashier = w.staff.cashier.id
    const boss = w.boss.id

    await inStorage((storage) => {
      const { sql } = storage
      // Closed bills at the same table, each with a delivered line and its history.
      sql.exec(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ${HISTORY})
        INSERT INTO resto_bills (id, outlet_id, company_id, number, business_date, seq, service_type, service_mode, status, table_id, created_by, created_at, closed_by, closed_at)
        SELECT 100000 + x, ?, ?, 'H-' || x, '2025-01-01', x, 'DINE_IN', 'PREPAID', 'PAID', ?, ?, '2025-01-01T00:00:00Z', ?, '2025-01-01T01:00:00Z' FROM n`, w.a, w.companyId, t.id, cashier, cashier)
      sql.exec(`INSERT INTO resto_bill_items (bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, status, created_by)
        SELECT id, outlet_id, company_id, ?, 'Es Teh', 8000, 1, 'DELIVERED', ? FROM resto_bills WHERE id > 100000`, w.tea, cashier)
      sql.exec(`INSERT INTO resto_item_events (item_id, from_status, to_status, actor_user_id, at, settled)
        SELECT id, 'READY', 'DELIVERED', ?, '2025-01-01T00:00:00Z', 1 FROM resto_bill_items WHERE bill_id > 100000`, cashier)

      let cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
      const metered = new Proxy(sql, {
        get: (target, name) => name !== 'exec' ? Reflect.get(target, name, target) : (query: string, ...params: SqlStorageValue[]) => {
          const cursor = target.exec(query, ...params)
          cursors.push(cursor)
          return cursor
        },
      })
      const rowsRead = (work: () => unknown) => {
        cursors = []
        const result = work()
        return { result, rows: cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0) }
      }

      const bills = rowsRead(() => listBills(metered, cashier, w.a))
      expect(bills.result).toMatchObject({ bills: [{ id: open.id }] })
      const tables = rowsRead(() => occupiedTables(metered, cashier, w.a))
      expect(tables.result).toMatchObject({ tables: [{ id: t.id, bills: [{ id: open.id }] }] })
      const release = rowsRead(() => releaseTable({ sql: metered, transactionSync: run => storage.transactionSync(run) }, cashier, w.a, t.id, {}))
      expect(release.result).toMatchObject({ status: 409 }) // the open bill is unpaid
      const shift = rowsRead(() => currentShift(metered, cashier, w.a))
      expect(shift.result).toMatchObject({ recap: { openBills: 1 } })
      const report = rowsRead(() => outletReport(metered, boss, w.a, { from: '2026-01-01', to: '2026-01-01' }))
      expect(report.result).toMatchObject({ paidVoids: [] })
      const page = rowsRead(() => outletTransactions(metered, boss, w.a, { from: '2026-01-01', to: '2026-01-01', before: '1' }))
      expect(page.result).toMatchObject({ bills: [] })
      const unfinished = rowsRead(() => outletHasUnfinishedWork(metered, w.a))
      expect(unfinished.result).toBe(true)

      const reads = { bills: bills.rows, tables: tables.rows, release: release.rows, shift: shift.rows, report: report.rows, page: page.rows, unfinished: unfinished.rows }
      expect(Object.entries(reads).filter(([, rows]) => rows > LIMIT)).toEqual([])
    })
  })
})
