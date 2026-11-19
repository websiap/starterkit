// The printed cash-out voucher of an expense (A4). Pure; the layout is `ledger/voucher-print.ts`.
import type { PrintFormat, PrintParty } from '@/features/ledger/document-print'
import { formatPercent } from '@/features/ledger/document-format'
import type { BusinessProfile } from '@/features/ledger/profile'
import { voucherPrintHtml } from '@/features/ledger/voucher-print'
import type { Expense } from './contract'

/** What was paid for: each line (with its account), and, when prices exclude tax, the tax per rate, so the rows add up to the total. */
export function expensePrintHtml({ expense, profile, payee }: { expense: Expense; profile: BusinessProfile; payee: PrintParty }, fmt: PrintFormat): string {
  const rows = [
    ...expense.lines.map((line) => ({
      label: line.description || line.account_name,
      sub: `${line.account_code} ${line.account_name}${line.tax_rate > 0 ? ` · ${expense.prices_include_tax ? 'termasuk' : 'kena'} pajak ${formatPercent(line.tax_rate)}` : ''}`,
      amount: line.amount,
    })),
    ...(expense.prices_include_tax ? [] : expense.totals.groups.map((group) => ({ label: `Pajak ${formatPercent(group.rate)}`, amount: group.tax }))),
  ]
  return voucherPrintHtml({
    title: 'BUKTI PENGELUARAN', number: expense.number, partyLabel: 'Dibayarkan kepada', partyName: expense.contact_name ?? '',
    dates: [['Tanggal', fmt.date(expense.date)]], reference: expense.reference, sourceLabel: 'Dibayar dari', sourceName: expense.payment_account_name,
    rowsHeader: 'Pengeluaran untuk', rows, totalLabel: 'Total dibayar', total: expense.total, currency: expense.currency_code, notes: expense.notes,
    signatures: ['Dibuat oleh', 'Disetujui oleh', 'Diterima oleh'],
  }, { profile, party: payee }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const expensePrintTitle = (expense: { number: string; contact_name: string | null }, business: string) => [expense.number, expense.contact_name, business].filter(Boolean).join(' ')
