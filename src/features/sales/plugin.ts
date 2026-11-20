import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ReportPeriod } from '@/features/ledger/contract'
import type { ShareKind, AllocationInput, CreditNoteInput, EstimateInput, InvoiceInput, PaymentInput, ReceiptInput, RefundInput, SalesAccountsInput, WriteOffInput } from './contract'
import { posting } from '@/features/ledger/posting'
import * as creditNotes from './credit-notes'
import * as estimates from './estimates'
import * as invoices from './invoices'
import * as payments from './payments'
import * as receivables from './receivables'
import * as receipts from './receipts'
import * as shares from './shares'
import * as sales from './server'
import * as writeOffs from './write-offs'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
const DATE = (column: string) => `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`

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
    {
      // Invoices (F3 S2). `status` is stored for listing; the paid, credited, and written-off totals are kept by the
      // writes that change them (payments, credit notes, write-offs). Lines keep the tax rate they were saved with.
      // estimate_id and share_token are used by later steps (estimate conversion, the public link).
      name: 'sales_0002_invoices',
      sql: `CREATE TABLE invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    due_date TEXT NOT NULL ${DATE('due_date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    terms TEXT NOT NULL DEFAULT '' CHECK (length(terms) <= 1000),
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
    written_off_total INTEGER NOT NULL DEFAULT 0 CHECK (written_off_total >= 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'unpaid', 'partial', 'paid')),
    sent_at TEXT,
    share_token TEXT UNIQUE,
    viewed_at TEXT,
    estimate_id INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1,
    CHECK (paid_total + credited_total + written_off_total <= total)
  );
  CREATE INDEX invoices_contact ON invoices(contact_id, date);
  CREATE INDEX invoices_date ON invoices(date);
  CREATE INDEX invoices_open_due ON invoices(due_date) WHERE status IN ('unpaid', 'partial');
  CREATE TABLE invoice_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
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
    UNIQUE (invoice_id, line_no)
  );
  CREATE INDEX invoice_lines_item ON invoice_lines(item_id) WHERE item_id IS NOT NULL;`,
    },
    {
      // Payments received (F3 S4). A payment is posted at once; `unapplied` is what is left after its allocations (credit the
      // customer still has). An allocation with a null invoice_id goes to the customer's opening balance.
      name: 'sales_0003_payments',
      sql: `CREATE TABLE payments_received (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    deposit_account_id INTEGER NOT NULL REFERENCES accounts(id),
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
  CREATE INDEX payments_received_contact ON payments_received(contact_id, date);
  CREATE INDEX payments_received_date ON payments_received(date);
  CREATE TABLE payment_received_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_id INTEGER NOT NULL REFERENCES payments_received(id) ON DELETE CASCADE,
    invoice_id INTEGER REFERENCES invoices(id),
    amount INTEGER NOT NULL CHECK (amount > 0)
  );
  CREATE UNIQUE INDEX payment_received_allocations_target ON payment_received_allocations(payment_id, coalesce(invoice_id, 0));
  CREATE INDEX payment_received_allocations_invoice ON payment_received_allocations(invoice_id) WHERE invoice_id IS NOT NULL;`,
    },
    {
      // Estimates (F3 S5). They post nothing. `converted_invoice_id` has no foreign key (the invoice may be deleted, which
      // reopens the estimate); the invoice keeps `estimate_id` the same way. `share_token` and `viewed_at` are for the public link.
      name: 'sales_0004_estimates',
      sql: `CREATE TABLE estimates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    expiry_date TEXT NOT NULL ${DATE('expiry_date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    terms TEXT NOT NULL DEFAULT '' CHECK (length(terms) <= 1000),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    discount_kind TEXT NOT NULL DEFAULT 'percent' CHECK (discount_kind IN ('percent', 'amount')),
    discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    subtotal INTEGER NOT NULL,
    discount_total INTEGER NOT NULL CHECK (discount_total >= 0),
    adjustment INTEGER NOT NULL DEFAULT 0,
    tax_total INTEGER NOT NULL CHECK (tax_total >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'converted')),
    converted_invoice_id INTEGER,
    sent_at TEXT,
    share_token TEXT UNIQUE,
    viewed_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX estimates_contact ON estimates(contact_id, date);
  CREATE INDEX estimates_date ON estimates(date);
  CREATE INDEX estimates_converted ON estimates(converted_invoice_id) WHERE converted_invoice_id IS NOT NULL;
  CREATE TABLE estimate_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    estimate_id INTEGER NOT NULL REFERENCES estimates(id) ON DELETE CASCADE,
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
    UNIQUE (estimate_id, line_no)
  );
  CREATE INDEX estimate_lines_item ON estimate_lines(item_id) WHERE item_id IS NOT NULL;`,
    },
    {
      // Sales receipts (F3 S5b): a sale paid at once to a cash or bank account. contact_id is null for a walk-in buyer.
      name: 'sales_0005_receipts',
      sql: `CREATE TABLE sales_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    deposit_account_id INTEGER NOT NULL REFERENCES accounts(id),
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    terms TEXT NOT NULL DEFAULT '' CHECK (length(terms) <= 1000),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    discount_kind TEXT NOT NULL DEFAULT 'percent' CHECK (discount_kind IN ('percent', 'amount')),
    discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
    subtotal INTEGER NOT NULL,
    discount_total INTEGER NOT NULL CHECK (discount_total >= 0),
    adjustment INTEGER NOT NULL DEFAULT 0,
    tax_total INTEGER NOT NULL CHECK (tax_total >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX sales_receipts_contact ON sales_receipts(contact_id, date) WHERE contact_id IS NOT NULL;
  CREATE INDEX sales_receipts_date ON sales_receipts(date);
  CREATE TABLE sales_receipt_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_id INTEGER NOT NULL REFERENCES sales_receipts(id) ON DELETE CASCADE,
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
    UNIQUE (receipt_id, line_no)
  );
  CREATE INDEX sales_receipt_lines_item ON sales_receipt_lines(item_id) WHERE item_id IS NOT NULL;`,
    },
    {
      // Credit notes (F3 S6). Posted at once. applied_total and refunded_total are kept by the writes that change the allocations
      // and refunds (applied + refunded never above the total). An allocation with a null invoice_id goes to the customer's opening balance.
      name: 'sales_0006_credit_notes',
      sql: `CREATE TABLE credit_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL ${DATE('date')},
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    terms TEXT NOT NULL DEFAULT '' CHECK (length(terms) <= 1000),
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
  CREATE INDEX credit_notes_contact ON credit_notes(contact_id, date);
  CREATE INDEX credit_notes_date ON credit_notes(date);
  CREATE TABLE credit_note_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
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
    UNIQUE (credit_note_id, line_no)
  );
  CREATE INDEX credit_note_lines_item ON credit_note_lines(item_id) WHERE item_id IS NOT NULL;
  CREATE TABLE credit_note_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
    invoice_id INTEGER REFERENCES invoices(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    date TEXT NOT NULL ${DATE('date')}
  );
  CREATE UNIQUE INDEX credit_note_allocations_target ON credit_note_allocations(credit_note_id, coalesce(invoice_id, 0));
  CREATE INDEX credit_note_allocations_invoice ON credit_note_allocations(invoice_id) WHERE invoice_id IS NOT NULL;
  CREATE TABLE credit_note_refunds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
    date TEXT NOT NULL ${DATE('date')},
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX credit_note_refunds_note ON credit_note_refunds(credit_note_id);`,
    },
    {
      // Write-offs of bad debts (F3 S7): one row per write-off, each with its own entries (source invoice_write_off).
      // invoices.written_off_total is their sum, kept by the writes.
      name: 'sales_0007_write_offs',
      sql: `CREATE TABLE invoice_write_offs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    date TEXT NOT NULL ${DATE('date')},
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 200),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX invoice_write_offs_invoice ON invoice_write_offs(invoice_id);`,
    },
    {
      // A bank fee on a payment received (F5 S5): the bank keeps `fee` of the amount, so the deposit account gets
      // `amount - fee` and the fee account (an expense) `fee`; the receivable and the allocations still take the whole amount.
      name: 'sales_0008_payment_fee',
      sql: `ALTER TABLE payments_received ADD COLUMN fee INTEGER NOT NULL DEFAULT 0 CHECK (fee >= 0);
  ALTER TABLE payments_received ADD COLUMN fee_account_id INTEGER REFERENCES accounts(id);`,
    },
    {
      // Credit note lines of an inventory item say whether the goods come back into stock ("kembalikan ke stok"); off,
      // the line only lowers the income (F7). Other lines ignore it.
      name: 'sales_0009_restock',
      sql: `ALTER TABLE credit_note_lines ADD COLUMN restock INTEGER NOT NULL DEFAULT 1 CHECK (restock IN (0, 1));`,
    },
  ],
  rpc: {
    salesAccounts: read(({ sql }: RpcContext) => sales.salesAccounts(sql)),
    salesSaveAccounts: write(({ sql }: RpcContext, input: SalesAccountsInput) => sales.saveSalesAccounts(sql, input)),
    salesInvoices: read(({ sql }: RpcContext, search: string, contactId: number | null) => invoices.listInvoices(sql, search, contactId)),
    salesInvoiceCounts: read(({ sql }: RpcContext) => invoices.invoiceCounts(sql)),
    salesInvoice: read(({ sql }: RpcContext, id: number) => invoices.getInvoice(sql, id)),
    salesSaveInvoice: write(({ sql, storage }: RpcContext, userId: number, input: InvoiceInput, id?: number) => posting(storage, () => invoices.saveInvoice(sql, userId, input, id))),
    salesPayments: read(({ sql }: RpcContext, search: string, contactId: number | null) => payments.listPayments(sql, search, contactId)),
    salesPayment: read(({ sql }: RpcContext, id: number) => payments.getPayment(sql, id)),
    salesOpenItems: read(({ sql }: RpcContext, contactId: number, paymentId: number) => payments.openItems(sql, contactId, paymentId)),
    salesSavePayment: write(({ sql, storage }: RpcContext, userId: number, input: PaymentInput, id?: number) => posting(storage, () => payments.savePayment(sql, userId, input, id))),
    salesDeletePayment: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => payments.deletePayment(sql, id))),
    salesEstimates: read(({ sql }: RpcContext, search: string, contactId: number | null) => estimates.listEstimates(sql, search, contactId)),
    salesEstimate: read(({ sql }: RpcContext, id: number) => estimates.getEstimate(sql, id)),
    salesSaveEstimate: write(({ sql, storage }: RpcContext, userId: number, input: EstimateInput, id?: number) => posting(storage, () => estimates.saveEstimate(sql, userId, input, id))),
    salesSetEstimateStatus: write(({ sql, storage }: RpcContext, id: number, status: string) => posting(storage, () => estimates.setEstimateStatus(sql, id, status))),
    salesDeleteEstimate: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => estimates.deleteEstimate(sql, id))),
    salesReceipts: read(({ sql }: RpcContext, search: string, contactId: number | null) => receipts.listReceipts(sql, search, contactId)),
    salesReceipt: read(({ sql }: RpcContext, id: number) => receipts.getReceipt(sql, id)),
    salesSaveReceipt: write(({ sql, storage }: RpcContext, userId: number, input: ReceiptInput, id?: number) => posting(storage, () => receipts.saveReceipt(sql, userId, input, id))),
    salesDeleteReceipt: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => receipts.deleteReceipt(sql, id))),
    salesCreditNotes: read(({ sql }: RpcContext, search: string, contactId: number | null) => creditNotes.listCreditNotes(sql, search, contactId)),
    salesCreditNote: read(({ sql }: RpcContext, id: number) => creditNotes.getCreditNote(sql, id)),
    salesCreditOpen: read(({ sql }: RpcContext, id: number) => creditNotes.creditOpenItems(sql, id)),
    salesSaveCreditNote: write(({ sql, storage }: RpcContext, userId: number, input: CreditNoteInput, id?: number) => posting(storage, () => creditNotes.saveCreditNote(sql, userId, input, id))),
    salesDeleteCreditNote: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => creditNotes.deleteCreditNote(sql, id))),
    salesApplyCredit: write(({ sql, storage }: RpcContext, id: number, allocations: AllocationInput[], version?: number) => posting(storage, () => creditNotes.applyCreditNote(sql, id, allocations, version))),
    salesAddRefund: write(({ sql, storage }: RpcContext, userId: number, id: number, input: RefundInput) => posting(storage, () => creditNotes.addRefund(sql, userId, id, input))),
    salesDeleteRefund: write(({ sql, storage }: RpcContext, id: number, refundId: number) => posting(storage, () => creditNotes.deleteRefund(sql, id, refundId))),
    salesAddWriteOff: write(({ sql, storage }: RpcContext, userId: number, invoiceId: number, input: WriteOffInput) => posting(storage, () => writeOffs.addWriteOff(sql, userId, invoiceId, input))),
    salesDeleteWriteOff: write(({ sql, storage }: RpcContext, invoiceId: number, writeOffId: number) => posting(storage, () => writeOffs.deleteWriteOff(sql, invoiceId, writeOffId))),
    salesArAging: read(({ sql }: RpcContext, date: string) => receivables.arAging(sql, date)),
    salesCustomerBalances: read(({ sql }: RpcContext, period: ReportPeriod, zero: boolean) => receivables.customerBalances(sql, period, zero)),
    salesCustomerStatement: read(({ sql }: RpcContext, contactId: number, period: ReportPeriod) => receivables.customerStatement(sql, contactId, period)),
    salesReceivablesHome: read(({ sql }: RpcContext) => receivables.receivablesHome(sql)),
    salesSearch: read(({ sql }: RpcContext, query: string) => receivables.searchSales(sql, query)),
    salesShare: write(({ sql, storage }: RpcContext, kind: ShareKind, id: number, mode: 'get' | 'renew' | 'stop') => posting(storage, () => shares.shareDocument(sql, kind, id, mode))),
    // Opening a shared page marks when it was viewed, so it writes.
    salesPublicDocument: write(({ sql }: RpcContext, kind: ShareKind, token: string) => shares.publicDocument(sql, kind, token)),
    salesDeleteInvoice: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => invoices.deleteInvoice(sql, id))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
