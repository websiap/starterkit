import { CalendarClock, FileMinus, FilePlus2, FileSpreadsheet, HandCoins, Plus, ReceiptText, ShoppingBag, Truck } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import type { PurchasesHit, PurchasesHitKind } from './contract'
import { registerPeek } from '@/features/ledger/app/peek'

// Links to these records inside another drawer open them stacked on top (ledger/app/peek.tsx).
registerPeek('/app/bills', () => import('./app/BillDrawer').then((module) => module.BillDrawer), '/api/bills')
registerPeek('/app/payments-made', () => import('./app/PaymentMadeDrawer').then((module) => module.PaymentMadeDrawer), '/api/payments-made')
registerPeek('/app/vendor-credits', () => import('./app/VendorCreditDrawer').then((module) => module.VendorCreditDrawer), '/api/vendor-credits')
registerPeek('/app/expenses', () => import('./app/ExpenseDrawer').then((module) => module.ExpenseDrawer), '/api/expenses')

const HITS: Record<PurchasesHitKind, { group: string; path: string; icon: typeof FilePlus2 }> = {
  bill: { group: 'Tagihan', path: '/app/bills', icon: FilePlus2 },
  payment: { group: 'Pembayaran tagihan', path: '/app/payments-made', icon: HandCoins },
  vendor_credit: { group: 'Nota kredit pemasok', path: '/app/vendor-credits', icon: FileMinus },
  expense: { group: 'Pengeluaran', path: '/app/expenses', icon: ReceiptText },
}

export default defineClient({
  nav: [
    { area: 'app', path: '/app/bills', label: 'Tagihan', icon: FilePlus2, order: 211, group: 'Pembelian' },
    { area: 'app', path: '/app/payments-made', label: 'Pembayaran tagihan', icon: HandCoins, order: 212, group: 'Pembelian' },
    { area: 'app', path: '/app/vendor-credits', label: 'Nota kredit pemasok', icon: FileMinus, order: 213, group: 'Pembelian' },
    { area: 'app', path: '/app/expenses', label: 'Pengeluaran', icon: ReceiptText, order: 214, group: 'Pembelian' },
    { area: 'app', path: '/app/reports/ap-aging', label: 'Umur hutang', icon: CalendarClock, order: 340, group: 'Laporan' },
    { area: 'app', path: '/app/reports/vendor-balances', label: 'Ringkasan saldo pemasok', icon: Truck, order: 341, group: 'Laporan' },
    { area: 'app', path: '/app/reports/vendor-statement', label: 'Rekening pemasok', icon: FileSpreadsheet, order: 342, group: 'Laporan' },
    { area: 'admin', path: '/admin/purchases', label: 'Pembelian', icon: ShoppingBag, order: 88.5 },
  ],
  commands: [
    { id: 'purchases.expense.new', area: 'app', label: 'Pengeluaran baru', group: 'Pembelian', keywords: ['pengeluaran', 'biaya', 'expense', 'beban', 'kas keluar'], shortcut: 'shift+x', icon: Plus, href: '/app/expenses/new' },
    { id: 'purchases.credit.new', area: 'app', label: 'Nota kredit pemasok baru', group: 'Pembelian', keywords: ['nota kredit', 'retur', 'pemasok', 'vendor credit', 'koreksi'], icon: Plus, href: '/app/vendor-credits/new' },
    { id: 'purchases.payment.new', area: 'app', label: 'Pembayaran tagihan baru', group: 'Pembelian', keywords: ['pembayaran', 'bayar', 'payment', 'pemasok', 'lunasi'], shortcut: 'shift+m', icon: Plus, href: '/app/payments-made/new' },
    { id: 'purchases.bill.new', area: 'app', label: 'Tagihan pembelian baru', group: 'Pembelian', keywords: ['tagihan', 'bill', 'pembelian', 'pemasok', 'utang'], shortcut: 'shift+b', icon: Plus, href: '/app/bills/new' },
  ],
  // Purchase documents by number, the vendor's own number or reference, or vendor name.
  search: async (query) => {
    const { items } = await request<{ items: PurchasesHit[] }>(`/api/purchases/search?${new URLSearchParams({ q: query })}`)
    return items.map((hit) => ({ id: `${hit.kind}:${hit.id}`, label: hit.label, description: hit.description, group: HITS[hit.kind].group, href: `${HITS[hit.kind].path}?view=${hit.id}`, icon: HITS[hit.kind].icon }))
  },
})
