import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { SalesAccountsInput } from './contract'
import * as sales from './server'

const plugin = definePlugin({
  name: 'sales',
  after: ['ledger', 'contacts', 'items'],
  migrations: [
    {
      // The accounts sales documents post to besides each line's own (chosen on /admin/sales), and the number
      // sequences of every sales document (R-NUM-1); the documents' tables come in later migrations.
      name: 'sales_0001_settings',
      sql: `CREATE TABLE sales_accounts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    discount_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    write_off_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
  );
  INSERT INTO sales_accounts (id) VALUES (1);
  INSERT INTO sequences (doc_type, prefix, next_number, padding) VALUES
    ('estimate', 'PN-', 1, 5), ('invoice', 'INV-', 1, 5), ('sales_receipt', 'KW-', 1, 5), ('payment_received', 'PB-', 1, 5), ('credit_note', 'NK-', 1, 5);`,
    },
  ],
  rpc: {
    salesAccounts: read(({ sql }: RpcContext) => sales.salesAccounts(sql)),
    salesSaveAccounts: write(({ sql }: RpcContext, input: SalesAccountsInput) => sales.saveSalesAccounts(sql, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
