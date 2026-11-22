import { CalendarClock, FileMinus, FileSignature, FileText, HandCoins, Plus, Receipt, ScrollText, ShoppingCart, Users } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { SalesHit, SalesHitKind } from './contract'
import { registerPeek } from '@/features/ledger/app/peek'

// Links to these records inside another drawer open them stacked on top (ledger/app/peek.tsx).
registerPeek('/app/invoices', () => import('./app/InvoiceDrawer').then((module) => module.InvoiceDrawer), '/api/invoices')
registerPeek('/app/receipts', () => import('./app/ReceiptDrawer').then((module) => module.ReceiptDrawer), '/api/receipts')
registerPeek('/app/credit-notes', () => import('./app/CreditNoteDrawer').then((module) => module.CreditNoteDrawer), '/api/credit-notes')
registerPeek('/app/estimates', () => import('./app/EstimateDrawer').then((module) => module.EstimateDrawer), '/api/estimates')
registerPeek('/app/payments', () => import('./app/PaymentDrawer').then((module) => module.PaymentDrawer), '/api/payments')

const HITS: Record<SalesHitKind, { group: string; path: string; icon: typeof FileText }> = {
  invoice: { group: 'Faktur', path: '/app/invoices', icon: FileText },
  estimate: { group: 'Penawaran', path: '/app/estimates', icon: FileSignature },
  receipt: { group: 'Kuitansi', path: '/app/receipts', icon: Receipt },
  payment: { group: 'Pembayaran diterima', path: '/app/payments', icon: HandCoins },
  credit_note: { group: 'Nota kredit', path: '/app/credit-notes', icon: FileMinus },
}

export default defineClient({
  nav: [
    { area: 'app', path: '/app/estimates', label: 'Penawaran', icon: FileSignature, order: 199, group: 'Penjualan' },
    { area: 'app', path: '/app/invoices', label: 'Faktur', icon: FileText, order: 201, group: 'Penjualan' },
    { area: 'app', path: '/app/receipts', label: 'Kuitansi', icon: Receipt, order: 203, group: 'Penjualan' },
    { area: 'app', path: '/app/credit-notes', label: 'Nota kredit', icon: FileMinus, order: 204, group: 'Penjualan' },
    { area: 'app', path: '/app/payments', label: 'Pembayaran diterima', icon: HandCoins, order: 202, group: 'Penjualan' },
    { area: 'app', path: '/app/reports/ar-aging', label: 'Umur piutang', icon: CalendarClock, order: 330, group: 'Laporan' },
    { area: 'app', path: '/app/reports/customer-balances', label: 'Ringkasan saldo pelanggan', icon: Users, order: 331, group: 'Laporan' },
    { area: 'app', path: '/app/reports/customer-statement', label: 'Rekening pelanggan', icon: ScrollText, order: 332, group: 'Laporan' },
    { area: 'admin', path: '/admin/sales', label: 'Penjualan', icon: ShoppingCart, order: 88 },
  ],
  commands: [
    { id: 'sales.credit.new', area: 'app', label: 'Nota kredit baru', group: 'Penjualan', keywords: ['nota kredit', 'credit note', 'retur', 'koreksi'], icon: Plus, href: '/app/credit-notes/new' },
    { id: 'sales.receipt.new', area: 'app', label: 'Kuitansi penjualan baru', group: 'Penjualan', keywords: ['kuitansi', 'receipt', 'tunai', 'penjualan tunai', 'kasir'], shortcut: 'shift+r', icon: Plus, href: '/app/receipts/new' },
    { id: 'sales.estimate.new', area: 'app', label: 'Penawaran baru', group: 'Penjualan', keywords: ['penawaran', 'estimate', 'quote', 'quotation', 'harga'], shortcut: 'shift+e', icon: Plus, href: '/app/estimates/new' },
    { id: 'sales.invoice.new', area: 'app', label: 'Faktur penjualan baru', group: 'Penjualan', keywords: ['faktur', 'invoice', 'tagihan', 'penjualan'], shortcut: 'shift+i', icon: Plus, href: '/app/invoices/new' },
    { id: 'sales.payment.new', area: 'app', label: 'Pembayaran diterima baru', group: 'Penjualan', keywords: ['pembayaran', 'payment', 'terima', 'bayar', 'pelunasan'], shortcut: 'shift+p', icon: Plus, href: '/app/payments/new' },
  ],
  // Sales documents by number, reference, or customer name.
  search: async (query) => {
    const { items } = await request<{ items: SalesHit[] }>(`/api/sales/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => ({ id: `${hit.kind}:${hit.id}`, label: hit.label, description: hit.description, group: HITS[hit.kind].group, href: `${HITS[hit.kind].path}?view=${hit.id}`, icon: HITS[hit.kind].icon }))
  },
})
