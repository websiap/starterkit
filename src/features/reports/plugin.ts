import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ReportPeriod } from '@/features/ledger/contract'
import * as analysis from './analysis'
import { dashboard } from './dashboard'
import type { AnalysisSide, StatementQuery } from './contract'
import * as statements from './statements'

// The financial statements and analysis reports of F6, and the dashboard's numbers. It runs after every plugin whose
// tables it reads (they share one database).
const plugin = definePlugin({
  name: 'reports',
  after: ['ledger', 'contacts', 'items', 'sales', 'purchases', 'banking'],
  migrations: [
    {
      // Fills `ledger_entries.posted_at` (ledger_0006_posted_at) of rows posted before the column existed, from the
      // source's last change: `updated_at` where the source has one, else `created_at`. It lives here and not in the
      // ledger because it names tables of plugins that run after it. A source nobody can find keeps NULL.
      name: 'reports_0001_posted_at_backfill',
      sql: `UPDATE ledger_entries SET posted_at = CASE source_type
    WHEN 'journal' THEN (SELECT j.updated_at FROM journals j WHERE j.id = source_id)
    WHEN 'opening' THEN (SELECT j.updated_at FROM journals j WHERE j.id = source_id)
    WHEN 'invoice' THEN (SELECT v.updated_at FROM invoices v WHERE v.id = source_id)
    WHEN 'sales_receipt' THEN (SELECT r.updated_at FROM sales_receipts r WHERE r.id = source_id)
    WHEN 'credit_note' THEN (SELECT n.updated_at FROM credit_notes n WHERE n.id = source_id)
    WHEN 'credit_note_refund' THEN (SELECT r.created_at FROM credit_note_refunds r WHERE r.id = source_id)
    WHEN 'invoice_write_off' THEN (SELECT w.created_at FROM invoice_write_offs w WHERE w.id = source_id)
    WHEN 'payment_received' THEN (SELECT r.updated_at FROM payments_received r WHERE r.id = source_id)
    WHEN 'bill' THEN (SELECT b.updated_at FROM bills b WHERE b.id = source_id)
    WHEN 'payment_made' THEN (SELECT r.updated_at FROM payments_made r WHERE r.id = source_id)
    WHEN 'expense' THEN (SELECT x.updated_at FROM expenses x WHERE x.id = source_id)
    WHEN 'vendor_credit' THEN (SELECT n.updated_at FROM vendor_credits n WHERE n.id = source_id)
    WHEN 'vendor_credit_refund' THEN (SELECT r.created_at FROM vendor_credit_refunds r WHERE r.id = source_id)
    WHEN 'bank_transaction' THEN (SELECT t.updated_at FROM bank_transactions t WHERE t.id = source_id)
  END WHERE posted_at IS NULL;`,
    },
  ],
  rpc: {
    reportsDashboard: read(({ sql }: RpcContext) => dashboard(sql)),
    reportsProfitLoss: read(({ sql }: RpcContext, query: StatementQuery) => statements.profitLoss(sql, query)),
    reportsCashFlow: read(({ sql }: RpcContext, query: StatementQuery) => statements.cashFlow(sql, query)),
    reportsAnalysisByContact: read(({ sql }: RpcContext, side: AnalysisSide, period: ReportPeriod) => analysis.analysisByContact(sql, side, period)),
    reportsAnalysisByItem: read(({ sql }: RpcContext, side: AnalysisSide, period: ReportPeriod) => analysis.analysisByItem(sql, side, period)),
    reportsTaxSummary: read(({ sql }: RpcContext, period: ReportPeriod) => analysis.taxSummary(sql, period)),
    reportsBalanceSheet: read(({ sql }: RpcContext, query: StatementQuery) => statements.balanceSheet(sql, query)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
