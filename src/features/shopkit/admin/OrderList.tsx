/** @jsxImportSource react */
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '../payment'
import { allowed } from '../access-client'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Clock, Eye, PackageCheck, Truck, XCircle } from 'lucide-react'
import { rupiah } from '@/features/shopkit/format'
import { ADMIN_PAYMENT_LABELS, ORDER_TABS, type OrderSummary, type PaymentStatus } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { Checkbox } from '@/ui/components/checkbox'
import { usePublicSettings } from '@/ui/site'
import { PageHeader } from '@/ui/page'
import { ExportMenu } from './ExportMenu'
import { LabelFilter, OrderLabelBadges } from './OrderLabels'
import { ORDER_LINKS, SectionNav } from './SectionNav'
import { request } from '@/ui/shared'
import { toast } from 'sonner'
import { PrintMenu } from './OrderPrint'
import { RowActions } from '@/ui/RowActions'
import { canShip } from './OrderShipping'
import { PAYMENT_ACTION_LABELS, PaymentActionDialog, paymentChoices, type PaymentDialog } from './OrderPayment'
import { PaymentBadge, ShippingBadge } from './OrderStatus'

const FACETS = ['payment', 'method'] as const
const EXTRA = ['tab', 'from', 'to', 'label', 'preorder'] as const
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const FACET_OPTIONS: Facet[] = [
  { id: 'payment', title: 'Status Pembayaran', options: (Object.keys(ADMIN_PAYMENT_LABELS) as PaymentStatus[]).map((value) => ({ value, label: ADMIN_PAYMENT_LABELS[value] })) },
  { id: 'method', title: 'Metode', options: PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] })) },
]

const baseColumns: Column<OrderSummary>[] = [
  { id: 'created_at', header: 'Order', sortable: true, className: 'max-w-80', cell: (order) => <div className="min-w-0">
    <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(order.number)}`}>#{order.number} - {order.name}</Link>
    <p className="text-xs text-muted-foreground">{time.format(new Date(order.created_at))} · {order.item_count} barang</p>
  </div> },
  { id: 'total', header: 'Total', sortable: true, cell: (order) => <span className="whitespace-nowrap tabular-nums">{order.total === null ? 'Menunggu ongkir' : rupiah(order.total)}</span> },
  { id: 'status', header: 'Status', cell: (order) => <div className="flex flex-wrap gap-1"><PaymentBadge status={order.payment_status} /><ShippingBadge status={order.shipping_status} />{order.preorder && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Pre Order</span>}<OrderLabelBadges ids={order.labels} /></div> },
  { id: 'customer', header: 'Pelanggan', className: 'max-w-64', cell: (order) => <div className="min-w-0 text-sm">
    <p className="truncate">{order.email}</p><p className="truncate text-xs text-muted-foreground">{order.phone}</p>
  </div> },
]

/** Order > Daftar Order (`/admin/order/list?tab=`), with Berdu's tabs. */
export default function OrderList() {
  const table = useDataTable<OrderSummary>({ endpoint: '/api/admin/shopkit/orders', facets: FACETS, defaultSort: '-created_at', extra: EXTRA })
  const preorderOn = usePublicSettings()['shopkit.preorder'] === true
  const tab = table.extra.tab ?? ''
  const [chosen, setChosen] = useState<{ order: OrderSummary; dialog: PaymentDialog } | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const rows = table.data?.items ?? []
  const allOnPage = rows.length > 0 && rows.every((o) => selected.includes(o.number))
  const toggle = (number: string) => setSelected((s) => s.includes(number) ? s.filter((n) => n !== number) : [...s, number])
  const columns: Column<OrderSummary>[] = [
    { id: 'select', header: '', className: 'w-8', cell: (order) => <Checkbox aria-label={`Pilih ${order.number}`} checked={selected.includes(order.number)} onCheckedChange={() => toggle(order.number)} /> },
    ...baseColumns,
  ]
  const packable = rows.filter((o) => selected.includes(o.number) && o.shipping_status === 'unshipped' && (o.payment_status === 'paid' || o.payment_status === 'cod'))
  async function packSelected() {
    let done = 0
    for (const order of packable) {
      try { await request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}/shipping`, 'POST', { action: 'pack' }); done++ } catch { /* reported below */ }
    }
    if (done) toast.success(`${done} order ditandai sudah dipacking.`)
    if (done < packable.length) toast.error(`${packable.length - done} order gagal ditandai.`)
  }
  const quick = (order: OrderSummary) => {
    const choices = paymentChoices(order)
    const item = (dialog: PaymentDialog, icon: typeof Eye) => ({ label: PAYMENT_ACTION_LABELS[dialog],
      // A buyer's report is checked on the detail page, where it is shown.
      icon, hidden: !choices.includes(dialog) || (dialog === 'paid' && order.payment_status === 'confirmable'), onSelect: () => setChosen({ order, dialog }) })
    return <RowActions label={`Aksi untuk ${order.number}`}
      actions={[{ label: 'Lihat detail', icon: Eye, to: `/admin/order/detail/${encodeURIComponent(order.number)}` },
        { label: 'Kirim Barang', icon: PackageCheck, to: `/admin/order/fullfill/${encodeURIComponent(order.number)}`, hidden: !allowed('order.shipping') || !canShip(order.payment_status, order.shipping_status) },
        item('shipping_cost', Truck), item('paid', CircleCheck), item('expire', Clock)]}
      danger={[item('reject', XCircle)]} />
  }
  return <div className="space-y-6">
    <PageHeader title="Order" description="Semua pesanan toko, dari checkout pembeli."
      actions={<ExportMenu files={[{ kind: 'orders', label: 'Order di tab, periode, dan label ini', query: new URLSearchParams(Object.entries(table.extra).filter(([, v]) => v)).toString() }]} />} />
    <SectionNav links={ORDER_LINKS} label="Order" />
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
      <LabelFilter value={table.extra.label ?? ''} onChange={(label) => table.setExtra({ label })} />
      {(preorderOn || table.extra.preorder) && <label className="flex h-8 items-center gap-2"><Checkbox checked={table.extra.preorder === '1'} onCheckedChange={(on) => table.setExtra({ preorder: on === true ? '1' : '' })} />Hanya Pre Order</label>}
    </div>
    <div className="flex min-h-9 flex-wrap items-center gap-2 text-sm">
      <Button size="sm" variant="ghost" disabled={!rows.length}
        onClick={() => setSelected(allOnPage ? selected.filter((n) => !rows.some((o) => o.number === n)) : [...new Set([...selected, ...rows.map((o) => o.number)])])}>
        {allOnPage ? 'Batal pilih halaman ini' : 'Pilih semua di halaman ini'}</Button>
      {selected.length > 0 && <>
        <span className="font-medium">{selected.length} order dipilih</span>
        <PrintMenu numbers={selected} label="Print" />
        {allowed('order.shipping') && <Button size="sm" variant="outline" disabled={!packable.length} onClick={() => void packSelected()}>Telah Dipacking{packable.length ? ` (${packable.length})` : ''}</Button>}
        <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Hapus pilihan</Button>
      </>}
    </div>
    <DataTable table={table} columns={columns} facets={FACET_OPTIONS} rowKey={(order) => order.id}
      searchPlaceholder="Cari nomor, nama, email, telepon…" empty="Belum ada order di sini." actions={quick} />
    {chosen && <PaymentActionDialog number={chosen.order.number} facts={chosen.order} dialog={chosen.dialog} onClose={() => setChosen(null)} />}
  </div>
}
