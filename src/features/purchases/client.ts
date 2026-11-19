import { CalendarClock, FileMinus, FilePlus2, FileSpreadsheet, HandCoins, Plus, ReceiptText, ShoppingBag, Truck } from 'lucide-react'
import { defineClient } from '@/ui/pages'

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
})
