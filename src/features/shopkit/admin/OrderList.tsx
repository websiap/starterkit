/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Clock, Eye, PackageCheck, Truck, XCircle } from 'lucide-react'
import { rupiah } from '@/features/shopkit/format'
import { ADMIN_PAYMENT_LABELS, ORDER_TABS, type OrderSummary, type PaymentStatus } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { canShip } from './OrderShipping'
import { PAYMENT_ACTION_LABELS, PaymentActionDialog, paymentChoices, type PaymentDialog } from './OrderPayment'
import { PaymentBadge, ShippingBadge } from './OrderStatus'

const FACETS = ['payment', 'method'] as const
const EXTRA = ['tab', 'from', 'to'] as const
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const FACET_OPTIONS: Facet[] = [
  { id: 'payment', title: 'Status Pembayaran', options: (Object.keys(ADMIN_PAYMENT_LABELS) as PaymentStatus[]).map((value) => ({ value, label: ADMIN_PAYMENT_LABELS[value] })) },
  { id: 'method', title: 'Metode', options: [{ value: 'transfer', label: 'Transfer Bank' }, { value: 'cod', label: 'Bayar di Tempat' }] },
]

const columns: Column<OrderSummary>[] = [
  { id: 'created_at', header: 'Order', sortable: true, className: 'max-w-80', cell: (order) => <div className="min-w-0">
    <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(order.number)}`}>#{order.number} - {order.name}</Link>
    <p className="text-xs text-muted-foreground">{time.format(new Date(order.created_at))} · {order.item_count} barang</p>
  </div> },
  { id: 'total', header: 'Total', sortable: true, cell: (order) => <span className="whitespace-nowrap tabular-nums">{order.total === null ? 'Menunggu ongkir' : rupiah(order.total)}</span> },
  { id: 'status', header: 'Status', cell: (order) => <div className="flex flex-wrap gap-1"><PaymentBadge status={order.payment_status} /><ShippingBadge status={order.shipping_status} /></div> },
  { id: 'customer', header: 'Pelanggan', className: 'max-w-64', cell: (order) => <div className="min-w-0 text-sm">
    <p className="truncate">{order.email}</p><p className="truncate text-xs text-muted-foreground">{order.phone}</p>
  </div> },
]

/** Order > Daftar Order (`/admin/order/list?tab=`), with Berdu's tabs. */
export default function OrderList() {
  const table = useDataTable<OrderSummary>({ endpoint: '/api/admin/shopkit/orders', facets: FACETS, defaultSort: '-created_at', extra: EXTRA })
  const tab = table.extra.tab ?? ''
  const [chosen, setChosen] = useState<{ order: OrderSummary; dialog: PaymentDialog } | null>(null)
  const quick = (order: OrderSummary) => {
    const choices = paymentChoices(order)
    const item = (dialog: PaymentDialog, icon: typeof Eye) => ({ label: PAYMENT_ACTION_LABELS[dialog],
      // A buyer's report is checked on the detail page, where it is shown.
      icon, hidden: !choices.includes(dialog) || (dialog === 'paid' && order.payment_status === 'confirmable'), onSelect: () => setChosen({ order, dialog }) })
    return <RowActions label={`Aksi untuk ${order.number}`}
      actions={[{ label: 'Lihat detail', icon: Eye, to: `/admin/order/detail/${encodeURIComponent(order.number)}` },
        { label: 'Kirim Barang', icon: PackageCheck, to: `/admin/order/fullfill/${encodeURIComponent(order.number)}`, hidden: !canShip(order.payment_status, order.shipping_status) },
        item('shipping_cost', Truck), item('paid', CircleCheck), item('expire', Clock)]}
      danger={[item('reject', XCircle)]} />
  }
  return <div className="space-y-6">
    <PageHeader title="Order" description="Semua pesanan toko, dari checkout pembeli." />
    <div role="tablist" aria-label="Status order" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {ORDER_TABS.map((item) => <Button key={item.value} role="tab" aria-selected={tab === item.value} size="sm" className="shrink-0"
        variant={tab === item.value ? 'secondary' : 'ghost'} onClick={() => table.setExtra({ tab: item.value })}>{item.label}</Button>)}
    </div>
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label className="space-y-1"><span className="block text-xs text-muted-foreground">Dari tanggal</span>
        <Input type="date" className="h-8 w-40" value={table.extra.from ?? ''} onChange={(e) => table.setExtra({ from: e.target.value })} /></label>
      <label className="space-y-1"><span className="block text-xs text-muted-foreground">Sampai tanggal</span>
        <Input type="date" className="h-8 w-40" value={table.extra.to ?? ''} onChange={(e) => table.setExtra({ to: e.target.value })} /></label>
      {(table.extra.from || table.extra.to) && <Button size="sm" variant="ghost" onClick={() => table.setExtra({ from: '', to: '' })}>Hapus tanggal</Button>}
    </div>
    <DataTable table={table} columns={columns} facets={FACET_OPTIONS} rowKey={(order) => order.id}
      searchPlaceholder="Cari nomor, nama, email, telepon…" empty="Belum ada order di sini." actions={quick} />
    {chosen && <PaymentActionDialog number={chosen.order.number} facts={chosen.order} dialog={chosen.dialog} onClose={() => setChosen(null)} />}
  </div>
}
