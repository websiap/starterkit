import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { posting } from '@/features/ledger/posting'
import * as bills from './bills'
import type { BillInput, PaymentMadeInput, PurchasesAccountsInput } from './contract'
import * as payments from './payments'
import * as purchases from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
const DATE = (column: string) => `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`

const plugin = definePlugin({
  name: 'purchases',
  after: ['ledger', 'contacts', 'items'],
  migrations: [
    {
      // The account a bill's document discount posts to (chosen on /admin/purchases), and the number sequences of
      // every purchase document (R-NUM-1); the documents' tables come in later migrations.
      name: 'purchases_0001_settings',
      sql: `CREATE TABLE purchases_accounts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    discount_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
  );
  INSERT INTO purchases_accounts (id) VALUES (1);
  INSERT INTO sequences (doc_type, prefix, next_number, padding) VALUES
    ('bill', 'TG-', 1, 5), ('payment_made', 'BT-', 1, 5), ('vendor_credit', 'NKP-', 1, 5), ('expense', 'BY-', 1, 5);`,
    },
    {
      // Bills (F4 S2). `status` is stored for listing; the paid and credited totals are kept by the writes that change
      // them (payments made, vendor credits). `vendor_reference` is the vendor's own invoice number. Lines keep the tax
      // rate they were saved with.
      name: 'purchases_0002_bills',
      sql: `CREATE TABLE bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    vendor_reference TEXT NOT NULL DEFAULT '' CHECK (length(vendor_reference) <= 100),
    date TEXT NOT NULL ${DATE('date')},
    due_date TEXT NOT NULL ${DATE('due_date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    discount_kind TEXT NOT NULL DEFAULT 'percent' CHECK (discount_kind IN ('percent', 'amount')),
    discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    subtotal INTEGER NOT NULL,
    discount_total INTEGER NOT NULL CHECK (discount_total >= 0),
    adjustment INTEGER NOT NULL DEFAULT 0,
    tax_total INTEGER NOT NULL CHECK (tax_total >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    paid_total INTEGER NOT NULL DEFAULT 0 CHECK (paid_total >= 0),
    credited_total INTEGER NOT NULL DEFAULT 0 CHECK (credited_total >= 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'unpaid', 'partial', 'paid')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1,
    CHECK (paid_total + credited_total <= total)
  );
  CREATE INDEX bills_contact ON bills(contact_id, date);
  CREATE INDEX bills_date ON bills(date);
  CREATE INDEX bills_open_due ON bills(due_date) WHERE status IN ('unpaid', 'partial');
  CREATE INDEX bills_vendor_reference ON bills(contact_id, vendor_reference) WHERE vendor_reference != '';
  CREATE TABLE bill_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    item_id INTEGER REFERENCES items(id),
    description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    discount_rate INTEGER NOT NULL DEFAULT 0 CHECK (discount_rate BETWEEN 0 AND 10000),
    tax_rate_id INTEGER REFERENCES tax_rates(id),
    tax_rate INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 10000),
    amount INTEGER NOT NULL,
    UNIQUE (bill_id, line_no)
  );
  CREATE INDEX bill_lines_item ON bill_lines(item_id) WHERE item_id IS NOT NULL;`,
    },
    {
      // Payments made (F4 S3): the cash or bank account is credited and the vendor's payable debited; the allocations
      // lower the bills' balances (a null bill_id is the vendor's opening balance). `unapplied` is what is left.
      name: 'purchases_0003_payments',
      sql: `CREATE TABLE payments_made (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    payment_account_id INTEGER NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    unapplied INTEGER NOT NULL CHECK (unapplied >= 0 AND unapplied <= amount),
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX payments_made_contact ON payments_made(contact_id, date);
  CREATE INDEX payments_made_date ON payments_made(date);
  CREATE TABLE payment_made_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_id INTEGER NOT NULL REFERENCES payments_made(id) ON DELETE CASCADE,
    bill_id INTEGER REFERENCES bills(id),
    amount INTEGER NOT NULL CHECK (amount > 0)
  );
  CREATE UNIQUE INDEX payment_made_allocations_target ON payment_made_allocations(payment_id, coalesce(bill_id, 0));
  CREATE INDEX payment_made_allocations_bill ON payment_made_allocations(bill_id) WHERE bill_id IS NOT NULL;`,
    },
  ],
  rpc: {
    purchasesAccounts: read(({ sql }: RpcContext) => purchases.purchasesAccounts(sql)),
    purchasesSaveAccounts: write(({ sql }: RpcContext, input: PurchasesAccountsInput) => purchases.savePurchasesAccounts(sql, input)),
    purchasesBills: read(({ sql }: RpcContext, search: string, contactId: number | null) => bills.listBills(sql, search, contactId)),
    purchasesBillCounts: read(({ sql }: RpcContext) => bills.billCounts(sql)),
    purchasesBill: read(({ sql }: RpcContext, id: number) => bills.getBill(sql, id)),
    purchasesSaveBill: write(({ sql, storage }: RpcContext, userId: number, input: BillInput, id?: number) => posting(storage, () => bills.saveBill(sql, userId, input, id))),
    purchasesPayments: read(({ sql }: RpcContext, search: string, contactId: number | null) => payments.listPayments(sql, search, contactId)),
    purchasesPayment: read(({ sql }: RpcContext, id: number) => payments.getPayment(sql, id)),
    purchasesOpenBills: read(({ sql }: RpcContext, contactId: number, paymentId: number) => payments.openItems(sql, contactId, paymentId)),
    purchasesSavePayment: write(({ sql, storage }: RpcContext, userId: number, input: PaymentMadeInput, id?: number) => posting(storage, () => payments.savePayment(sql, userId, input, id))),
    purchasesDeletePayment: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => payments.deletePayment(sql, id))),
    purchasesDeleteBill: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => bills.deleteBill(sql, id))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
