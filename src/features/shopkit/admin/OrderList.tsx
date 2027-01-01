/** @jsxImportSource react */
import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isAwaitingPayment, isBalanceClosed, isMoneyReceived, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '../payment'
import { allowed, balanceOn, balanceUsed, useBalanceState } from '../access-client'
import { useState } from 'react'
import { Calendar, ChevronDown, CircleCheck, Clock, ExternalLink, Eye, PackageCheck, Truck, XCircle } from 'lucide-react'
import { rupiah } from '@/features/shopkit/format'
import { ADMIN_PAYMENT_LABELS, canSendPayment, ORDER_TABS, type OrderSummary, type PaymentStatus } from '@/features/shopkit/order'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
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
import { OrderSheet } from './OrderDetail'
import { PaymentBadge, ShippingBadge } from './OrderStatus'

const FACETS = ['payment', 'method'] as const
const EXTRA = ['tab', 'from', 'to', 'label', 'preorder'] as const
const PRIMARY_ORDER_TABS = new Set(['', 'active', 'unpaid', 'unshipped', 'shipped', 'done'])
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const FACET_OPTIONS: Facet[] = [
  { id: 'payment', title: 'Status Pembayaran', options: (Object.keys(ADMIN_PAYMENT_LABELS) as PaymentStatus[]).map((value) => ({ value, label: ADMIN_PAYMENT_LABELS[value] })) },
  { id: 'method', title: 'Metode', options: PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] })) },
]

/** Order > Daftar Order (`/admin/order/list?tab=`), with Berdu's tabs and quick-view sheet. */
export default function OrderList() {
  useBalanceState()
  const showBalanceMethod = balanceOn() || balanceUsed()
  const facetOptions: Facet[] = [
    FACET_OPTIONS[0]!,
    showBalanceMethod
      ? { id: 'method', title: 'Metode', options: [...PAYMENT_METHODS, 'balance' as const].map((value) => ({ value, label: DISPLAY_PAYMENT_METHOD_LABELS[value] })) }
      : FACET_OPTIONS[1]!,
  ]
  const table = useDataTable<OrderSummary>({ endpoint: '/api/admin/shopkit/orders', facets: FACETS, defaultSort: '-created_at', extra: EXTRA })
  const preorderOn = usePublicSettings()['shopkit.preorder'] === true
  const tab = table.extra.tab ?? ''
  const [chosen, setChosen] = useState<{ order: OrderSummary; dialog: PaymentDialog } | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const rows = table.data?.items ?? []
  const allOnPage = rows.length > 0 && rows.every((o) => selected.includes(o.number))
  const someOnPage = rows.some((o) => selected.includes(o.number))
  const toggleAll = () => setSelected(allOnPage ? selected.filter((n) => !rows.some((o) => o.number === n)) : [...new Set([...selected, ...rows.map((o) => o.number)])])
  const toggle = (number: string) => setSelected((s) => s.includes(number) ? s.filter((n) => n !== number) : [...s, number])
  const columns: Column<OrderSummary>[] = [
    {
      id: 'select',
      cardLabel: 'Pilih semua di halaman ini',
      header: <Checkbox aria-label={allOnPage ? 'Batal pilih halaman ini' : 'Pilih semua di halaman ini'} disabled={!rows.length}
        checked={allOnPage ? true : someOnPage ? 'indeterminate' : false} onCheckedChange={toggleAll} />,
      className: 'w-8',
      cell: (order) => <Checkbox aria-label={`Pilih ${order.number}`} checked={selected.includes(order.number)} onCheckedChange={() => toggle(order.number)} />,
    },
    { id: 'created_at', header: 'Order', sortable: true, className: 'max-w-80', cell: (order) => <div className="min-w-0">
      <button type="button" onClick={() => setViewing(order.number)} className="block max-w-full break-words text-left font-medium hover:text-primary hover:underline sm:truncate">#{order.number} - {order.name}</button>
      <p className="text-xs text-muted-foreground">{time.format(new Date(order.created_at))} · {order.item_count} barang</p>
    </div> },
    { id: 'total', header: 'Total', sortable: true, cell: (order) => {
      const used = order.balance_used ?? 0
      const due = dueOf(order.total, used)
      const note = used <= 0 ? null
        : isBalanceClosed(order.payment_status, order.balance_state, order.shipping_status) ? `Saldo ${rupiah(used)} dikembalikan`
        : order.balance_full ? 'Dibayar saldo'
        : isMoneyReceived(order.payment_status)
          ? order.balance_state === 'returned' ? `Saldo ${rupiah(used)} dikembalikan` : `Saldo ${rupiah(used)}`
        : isAwaitingPayment(order.payment_status, order.shipping_status) && due !== null ? `Sisa ${rupiah(due)}`
        : `Saldo ${rupiah(used)}`
      return <div className="tabular-nums sm:whitespace-nowrap">
        <span>{order.total === null ? 'Menunggu ongkir' : rupiah(order.total)}</span>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    } },
    { id: 'status', header: 'Status', cell: (order) => <div className="flex flex-wrap gap-1"><PaymentBadge status={order.payment_status} /><ShippingBadge status={order.shipping_status} />{order.preorder && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Pre Order</span>}<OrderLabelBadges ids={order.labels} /></div> },
    { id: 'customer', header: 'Pelanggan', className: 'max-w-64', cell: (order) => <div className="min-w-0 text-sm">
      <p className="break-words sm:truncate">{order.email}</p><p className="break-words text-xs text-muted-foreground sm:truncate">{order.phone}</p>
    </div> },
  ]
  const packable = rows.filter((o) => selected.includes(o.number) && o.shipping_status === 'unshipped' && canSendPayment(o.payment_status))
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
      actions={[
        { label: 'Pratinjau cepat', icon: Eye, onSelect: () => setViewing(order.number) },
        { label: 'Buka detail penuh', icon: ExternalLink, to: `/admin/order/detail/${encodeURIComponent(order.number)}` },
        { label: 'Kirim Barang', icon: PackageCheck, to: `/admin/order/fullfill/${encodeURIComponent(order.number)}`, hidden: !allowed('order.shipping') || !canShip(order.payment_status, order.shipping_status) },
        item('shipping_cost', Truck), item('paid', CircleCheck), item('expire', Clock),
      ]}
      danger={[item('reject', XCircle)]} />
  }
  return <div className="space-y-6">
    <PageHeader title="Order" description="Semua pesanan toko, dari checkout pembeli."
      actions={<ExportMenu files={[{ kind: 'orders', label: 'Order di tab, periode, dan label ini', query: new URLSearchParams(Object.entries(table.extra).filter(([, v]) => v)).toString() }]} />} />
    <SectionNav links={ORDER_LINKS} label="Order" />
    <div className="flex flex-wrap items-center gap-1.5">
      <div role="tablist" aria-label="Status order" className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-1">
        {ORDER_TABS.filter((item) => PRIMARY_ORDER_TABS.has(item.value)).map((item) => <Button key={item.value} role="tab" aria-selected={tab === item.value} size="sm" className="h-7 shrink-0"
          variant={tab === item.value ? 'secondary' : 'ghost'} onClick={() => table.setExtra({ tab: item.value })}>{item.label}</Button>)}
      </div>
      {(() => {
        const more = ORDER_TABS.filter((item) => !PRIMARY_ORDER_TABS.has(item.value))
        const activeMore = more.find((item) => item.value === tab)
        return <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant={activeMore ? 'secondary' : 'outline'} className="h-8 gap-1">
              {activeMore ? activeMore.label : 'Status lain'}<ChevronDown className="size-3.5 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {more.map((item) => <DropdownMenuItem key={item.value} onSelect={() => table.setExtra({ tab: item.value })}>{item.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      })()}
    </div>
    {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
      <span className="font-medium">{selected.length} order dipilih</span>
      <PrintMenu numbers={selected} label="Print" />
      {allowed('order.shipping') && <Button size="sm" variant="outline" disabled={!packable.length} onClick={() => void packSelected()}>Telah Dipacking{packable.length ? ` (${packable.length})` : ''}</Button>}
      <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Hapus pilihan</Button>
    </div>}
    <DataTable table={table} columns={columns} facets={facetOptions} rowKey={(order) => order.id} mobileCards
      toolbar={<>
        <DateRangeFilter from={table.extra.from ?? ''} to={table.extra.to ?? ''} onChange={(patch) => table.setExtra(patch)} />
        <LabelFilter className="h-9" value={table.extra.label ?? ''} onChange={(label) => table.setExtra({ label })} />
        {(preorderOn || table.extra.preorder) && <label className="flex h-9 items-center gap-2 text-sm"><Checkbox checked={table.extra.preorder === '1'} onCheckedChange={(on) => table.setExtra({ preorder: on === true ? '1' : '' })} />Hanya Pre Order</label>}
      </>}
      searchPlaceholder="Cari nomor, nama, email, telepon…" empty="Belum ada order di sini." actions={quick} />
    <OrderSheet number={viewing} numbers={rows.map((o) => o.number)} onSelect={setViewing} onClose={() => setViewing(null)} />
    {chosen && <PaymentActionDialog number={chosen.order.number} facts={chosen.order} dialog={chosen.dialog} onClose={() => setChosen(null)} />}
  </div>
}

const localDay = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

function DateRangeFilter({ from, to, onChange }: { from: string; to: string; onChange: (patch: { from: string; to: string }) => void }) {
  const active = Boolean(from || to)
  const summary = from && to ? (from === to ? from : `${from} – ${to}`) : from ? `Dari ${from}` : to ? `Sampai ${to}` : ''
  const today = localDay(0)
  const monthStart = `${today.slice(0, 7)}-01`
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline" size="sm" className="h-9 border-dashed">
        <Calendar className="size-4" />Tanggal
        {active && <><span className="mx-1 h-4 w-px bg-border" /><Badge variant="secondary">{summary}</Badge></>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-72 space-y-3 p-3 text-sm">
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => onChange({ from: today, to: today })}>Hari ini</Button>
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => onChange({ from: localDay(-6), to: today })}>7 hari</Button>
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => onChange({ from: monthStart, to: today })}>Bulan ini</Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Dari</span>
          <Input type="date" className="h-8" value={from} onChange={(e) => onChange({ from: e.target.value, to })} /></label>
        <label className="space-y-1"><span className="block text-xs text-muted-foreground">Sampai</span>
          <Input type="date" className="h-8" value={to} onChange={(e) => onChange({ from, to: e.target.value })} /></label>
      </div>
      {active && <Button type="button" variant="ghost" size="sm" className="w-full justify-center" onClick={() => onChange({ from: '', to: '' })}>Hapus tanggal</Button>}
    </PopoverContent>
  </Popover>
}
