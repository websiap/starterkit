/** @jsxImportSource react */
// Small pieces shared by the ledger's pages.
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Label } from '@/ui/components/label'
import { formatNumber } from '@/ui/number'
import type { BooksState } from '../contract'

/** A labelled form field with its hint, or its error from the server. */
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {error ? <p className="text-xs text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

export const useBooksState = () => useQuery<BooksState>({ queryKey: ['/api/ledger/books'] })

/** Formats base-currency amounts with the base currency's decimals; negatives in parentheses, as in statements. */
export function useMoney() {
  const { data } = useBooksState()
  const decimals = data?.currencies.find((currency) => currency.code === data.books?.base_currency)?.precision ?? 0
  return { decimals, format: (value: number) => formatNumber(value, { decimals, negative: 'parentheses' }) }
}

const longDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** `2026-11-05` → `5 Nov 2026`. */
export const formatDate = (date: string) => longDate.format(new Date(`${date}T00:00:00Z`))

/** The source types that post entries, for a filter (each has a label in `sourceLink`). */
export const SOURCE_TYPES = ['journal', 'opening', 'invoice', 'sales_receipt', 'credit_note', 'credit_note_refund', 'invoice_write_off', 'payment_received', 'bill', 'expense', 'vendor_credit', 'vendor_credit_refund', 'payment_made', 'bank_transaction', 'cogs_invoice', 'cogs_receipt', 'cogs_credit_note', 'inventory_return_difference', 'adjustment'] as const

/** What posted an entry, and where to open it (null until that document's page exists). */
export function sourceLink(type: string, id: number): { label: string; href: string | null } {
  switch (type) {
    case 'journal': return { label: 'Jurnal umum', href: `/app/journals?view=${id}` }
    case 'invoice': return { label: 'Faktur penjualan', href: `/app/invoices?view=${id}` }
    case 'sales_receipt': return { label: 'Kuitansi penjualan', href: `/app/receipts?view=${id}` }
    case 'credit_note': return { label: 'Nota kredit', href: `/app/credit-notes?view=${id}` }
    case 'credit_note_refund': return { label: 'Pengembalian nota kredit', href: null }
    case 'invoice_write_off': return { label: 'Penghapusan piutang', href: null }
    case 'bill': return { label: 'Tagihan pembelian', href: `/app/bills?view=${id}` }
    case 'expense': return { label: 'Pengeluaran', href: `/app/expenses?view=${id}` }
    case 'vendor_credit': return { label: 'Nota kredit pemasok', href: `/app/vendor-credits?view=${id}` }
    case 'vendor_credit_refund': return { label: 'Pengembalian nota kredit pemasok', href: null }
    case 'payment_made': return { label: 'Pembayaran tagihan', href: `/app/payments-made?view=${id}` }
    case 'payment_received': return { label: 'Pembayaran diterima', href: `/app/payments?view=${id}` }
    case 'bank_transaction': return { label: 'Transaksi kas & bank', href: `/app/banking/transactions?view=${id}` }
    case 'opening': return { label: 'Saldo awal', href: '/app/opening-balances' }
    case 'adjustment': return { label: 'Penyesuaian stok', href: `/app/stock-adjustments?view=${id}` }
    case 'cogs_invoice': return { label: 'Harga pokok faktur', href: `/app/invoices?view=${id}` }
    case 'cogs_receipt': return { label: 'Harga pokok kuitansi', href: `/app/receipts?view=${id}` }
    case 'cogs_credit_note': return { label: 'Harga pokok nota kredit', href: `/app/credit-notes?view=${id}` }
    case 'inventory_return_difference': return { label: 'Selisih retur pembelian', href: `/app/vendor-credits?view=${id}` }
    default: return { label: `${type} #${id}`, href: null }
  }
}
