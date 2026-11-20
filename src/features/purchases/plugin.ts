import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ReportPeriod } from '@/features/ledger/contract'
import { posting } from '@/features/ledger/posting'
import * as bills from './bills'
import * as expenses from './expenses'
import type { BillAllocationInput, BillInput, ExpenseInput, PaymentMadeInput, PurchasesAccountsInput, VendorCreditInput, VendorRefundInput } from './contract'
import * as payables from './payables'
import * as payments from './payments'
import * as purchases from './server'
import * as vendorCredits from './vendor-credits'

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
    {
      // Vendor credits (F4 S4). Posted at once. applied_total and refunded_total are kept by the writes that change the
      // allocations and refunds (applied + refunded never above the total). An allocation with a null bill_id goes to the
      // vendor's opening balance.
      name: 'purchases_0004_vendor_credits',
      sql: `CREATE TABLE vendor_credits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    discount_kind TEXT NOT NULL DEFAULT 'percent' CHECK (discount_kind IN ('percent', 'amount')),
    discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    subtotal INTEGER NOT NULL,
    discount_total INTEGER NOT NULL CHECK (discount_total >= 0),
    adjustment INTEGER NOT NULL DEFAULT 0,
    tax_total INTEGER NOT NULL CHECK (tax_total >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    applied_total INTEGER NOT NULL DEFAULT 0 CHECK (applied_total >= 0),
    refunded_total INTEGER NOT NULL DEFAULT 0 CHECK (refunded_total >= 0),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1,
    CHECK (applied_total + refunded_total <= total)
  );
  CREATE INDEX vendor_credits_contact ON vendor_credits(contact_id, date);
  CREATE INDEX vendor_credits_date ON vendor_credits(date);
  CREATE TABLE vendor_credit_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor_credit_id INTEGER NOT NULL REFERENCES vendor_credits(id) ON DELETE CASCADE,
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
    UNIQUE (vendor_credit_id, line_no)
  );
  CREATE INDEX vendor_credit_lines_item ON vendor_credit_lines(item_id) WHERE item_id IS NOT NULL;
  CREATE TABLE vendor_credit_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor_credit_id INTEGER NOT NULL REFERENCES vendor_credits(id) ON DELETE CASCADE,
    bill_id INTEGER REFERENCES bills(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    date TEXT NOT NULL ${DATE('date')}
  );
  CREATE UNIQUE INDEX vendor_credit_allocations_target ON vendor_credit_allocations(vendor_credit_id, coalesce(bill_id, 0));
  CREATE INDEX vendor_credit_allocations_bill ON vendor_credit_allocations(bill_id) WHERE bill_id IS NOT NULL;
  CREATE TABLE vendor_credit_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor_credit_id INTEGER NOT NULL REFERENCES vendor_credits(id) ON DELETE CASCADE,
    date TEXT NOT NULL ${DATE('date')},
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX vendor_credit_refunds_credit ON vendor_credit_refunds(vendor_credit_id);`,
    },
    {
      // Expenses (F4 S5): paid at once from a cash or bank account, with an optional payee (a vendor) and several lines.
      // A line keeps the same columns as the other documents' lines (a quantity of one at the amount typed) so the
      // shared totals and line code apply.
      name: 'purchases_0005_expenses',
      sql: `CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    payment_account_id INTEGER NOT NULL REFERENCES accounts(id),
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    subtotal INTEGER NOT NULL,
    tax_total INTEGER NOT NULL CHECK (tax_total >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX expenses_contact ON expenses(contact_id, date) WHERE contact_id IS NOT NULL;
  CREATE INDEX expenses_date ON expenses(date);
  CREATE TABLE expense_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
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
    UNIQUE (expense_id, line_no)
  );`,
    },
    {
      // A bank fee on a payment made (F5 S5): the payment account pays `amount + fee`, the fee account (an expense)
      // takes `fee`; the payable and the allocations take the amount.
      name: 'purchases_0006_payment_fee',
      sql: `ALTER TABLE payments_made ADD COLUMN fee INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0);
  ALTER TABLE payments_made ADD COLUMN fee_account_id INTEGER REFERENCES accounts(id);`,
    },
    {
      // Vendor credit lines of an inventory item say whether the goods go back to the vendor ("kembalikan ke stok"); off,
      // the line only lowers a cost already spent (F7). Other lines ignore it.
      name: 'purchases_0007_restock',
      sql: `ALTER TABLE vendor_credit_lines ADD COLUMN restock INTEGER NOT NULL DEFAULT 1 CHECK (restock IN (0, 1));`,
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
    purchasesVendorCredits: read(({ sql }: RpcContext, search: string, contactId: number | null) => vendorCredits.listVendorCredits(sql, search, contactId)),
    purchasesVendorCredit: read(({ sql }: RpcContext, id: number) => vendorCredits.getVendorCredit(sql, id)),
    purchasesCreditOpen: read(({ sql }: RpcContext, id: number) => vendorCredits.creditOpenBills(sql, id)),
    purchasesSaveVendorCredit: write(({ sql, storage }: RpcContext, userId: number, input: VendorCreditInput, id?: number) => posting(storage, () => vendorCredits.saveVendorCredit(sql, userId, input, id))),
    purchasesDeleteVendorCredit: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => vendorCredits.deleteVendorCredit(sql, id))),
    purchasesApplyCredit: write(({ sql, storage }: RpcContext, id: number, allocations: BillAllocationInput[], version?: number) => posting(storage, () => vendorCredits.applyVendorCredit(sql, id, allocations, version))),
    purchasesAddRefund: write(({ sql, storage }: RpcContext, userId: number, id: number, input: VendorRefundInput) => posting(storage, () => vendorCredits.addRefund(sql, userId, id, input))),
    purchasesDeleteRefund: write(({ sql, storage }: RpcContext, id: number, refundId: number) => posting(storage, () => vendorCredits.deleteRefund(sql, id, refundId))),
    purchasesExpenses: read(({ sql }: RpcContext, search: string, contactId: number | null) => expenses.listExpenses(sql, search, contactId)),
    purchasesExpense: read(({ sql }: RpcContext, id: number) => expenses.getExpense(sql, id)),
    purchasesSaveExpense: write(({ sql, storage }: RpcContext, userId: number, input: ExpenseInput, id?: number) => posting(storage, () => expenses.saveExpense(sql, userId, input, id))),
    purchasesDeleteExpense: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => expenses.deleteExpense(sql, id))),
    purchasesApAging: read(({ sql }: RpcContext, date: string) => payables.apAging(sql, date)),
    purchasesVendorBalances: read(({ sql }: RpcContext, period: ReportPeriod, zero: boolean) => payables.vendorBalances(sql, period, zero)),
    purchasesVendorStatement: read(({ sql }: RpcContext, contactId: number, period: ReportPeriod) => payables.vendorStatement(sql, contactId, period)),
    purchasesPayablesHome: read(({ sql }: RpcContext) => payables.payablesHome(sql)),
    purchasesSearch: read(({ sql }: RpcContext, query: string) => payables.searchPurchases(sql, query)),
    purchasesDeleteBill: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => bills.deleteBill(sql, id))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
