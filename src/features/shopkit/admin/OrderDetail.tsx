/** @jsxImportSource react */
// Order > Detail Order (`/admin/order/detail/:number`): items with Laba, the buyer's payment reports, Riwayat, and the
// side column Berdu shows. Payment and shipping actions join in the next steps of Phase 5.
import { DISPLAY_PAYMENT_METHOD_LABELS, dueOf, isAwaitingPayment, isBalanceClosed, isCodReturned, isMoneyReceived } from '../payment'
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Copy, CopyPlus, ExternalLink, ImageOff, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatNumber, orderReadyLabel, preorderLabel, rupiah, signedRupiah, whatsappLink } from '@/features/shopkit/format'
import { isPaidActive, ORDER_EVENT_LABELS, PRINT_LABELS, STAFF_NOTE_MAX, type AdminOrder } from '@/features/shopkit/order'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { OrderPaymentActions } from './OrderPayment'
import { KINDS, PrintMenu } from './OrderPrint'
import { editable } from './OrderEdit'
import { OrderItemRefund } from './OrderItemRefund'
import { OrderShippingBox } from './OrderShipping'
import { OrderWhatsappButton } from './OrderWhatsapp'
import { PaymentBadge, ShippingBadge } from './OrderStatus'
import { OrderLabelPicker } from './OrderLabels'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const BACK = { to: '/admin/order/list', label: 'Daftar Order' }

export default function OrderDetail() {
  const { number = '' } = useParams()
  const { data: order, error } = useQuery<AdminOrder>({ queryKey: [`/api/admin/shopkit/orders/${encodeURIComponent(number)}`] })
  if (error) return <div className="space-y-6"><PageHeader title="Order" back={BACK} /><EmptyState title="Order tidak ditemukan" description={error.message} /></div>
  if (!order) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>

  return <div className="space-y-6">
    <PageHeader back={BACK} title={`#${order.number}`} description={`${order.buyer.name} · ${time.format(new Date(order.createdAt))}`}
      actions={<div className="flex flex-wrap items-center gap-1.5"><PaymentBadge status={order.paymentStatus} /><ShippingBadge status={order.shippingStatus} /><PrintMenu numbers={[order.number]} />
        {editable(order) && allowed('order.edit') && <Button size="sm" variant="outline" asChild><Link to={`/admin/order/edit/${encodeURIComponent(order.number)}`}>Edit Order</Link></Button>}
        {allowed('order.create') && <DuplicateButton number={order.number} />}</div>} />
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        {order.preorder && <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Pre Order</span>
          <span className="font-medium">{orderReadyLabel(order.preorder)}</span><span>· Barang dikirim setelah semua produk pre-order siap.</span>
        </p>}
        <PaymentBox order={order} />
        <OrderShippingBox order={order} />
        <Items order={order} />
        {order.payments.length > 0 && <Payments order={order} />}
        <History order={order} />
      </div>
      <Side order={order} sticky />
    </div>
  </div>
}

/** Quick-view order sheet on the order list: review, confirm payment, pack, and step through orders with Prev/Next. */
export function OrderSheet({ number, numbers, onSelect, onClose }: {
  number: string | null
  numbers: string[]
  onSelect: (number: string) => void
  onClose: () => void
}) {
  const index = number ? numbers.indexOf(number) : -1
  const prev = index > 0 ? numbers[index - 1]! : null
  const next = index >= 0 && index < numbers.length - 1 ? numbers[index + 1]! : null
  const { data: order, error } = useQuery<AdminOrder>({
    queryKey: [`/api/admin/shopkit/orders/${encodeURIComponent(number ?? '')}`],
    enabled: !!number,
  })

  useEffect(() => {
    if (!number) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return
      if (e.key === 'j' || e.key === 'ArrowDown') { if (next) { e.preventDefault(); onSelect(next) } }
      else if (e.key === 'k' || e.key === 'ArrowUp') { if (prev) { e.preventDefault(); onSelect(prev) } }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [number, prev, next, onSelect])

  return <Sheet open={number !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
      {number && <div className="flex h-full min-h-0 flex-col">
        <SheetHeader className="space-y-2 border-b pr-14">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <SheetTitle className="flex flex-wrap items-center gap-2">
                <span>#{number}</span>
                {order && <><PaymentBadge status={order.paymentStatus} /><ShippingBadge status={order.shippingStatus} /></>}
              </SheetTitle>
              <SheetDescription>
                {order ? `${order.buyer.name} · ${time.format(new Date(order.createdAt))}` : 'Memuat order…'}
              </SheetDescription>
            </div>
            <div className="flex items-center gap-1">
              {numbers.length > 1 && <>
                <span className="mr-1 text-xs tabular-nums text-muted-foreground">{index >= 0 ? `${index + 1}/${numbers.length}` : ''}</span>
                <Button type="button" size="icon" variant="outline" className="size-8" disabled={!prev} onClick={() => prev && onSelect(prev)} aria-label="Order sebelumnya" title="Sebelumnya (K / ↑)"><ChevronLeft className="size-4" /></Button>
                <Button type="button" size="icon" variant="outline" className="size-8" disabled={!next} onClick={() => next && onSelect(next)} aria-label="Order berikutnya" title="Berikutnya (J / ↓)"><ChevronRight className="size-4" /></Button>
              </>}
              {order && <PrintMenu numbers={[order.number]} />}
              <Button type="button" size="sm" variant="outline" asChild>
                <Link to={`/admin/order/detail/${encodeURIComponent(number)}`}><ExternalLink className="size-3.5" />Buka penuh</Link>
              </Button>
            </div>
          </div>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
          {error ? <EmptyState title="Order tidak ditemukan" description={error.message} />
            : !order ? <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
            : <>
              {order.preorder && <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Pre Order</span>
                <span className="font-medium">{orderReadyLabel(order.preorder)}</span><span>· Barang dikirim setelah semua produk pre-order siap.</span>
              </p>}
              <PaymentBox order={order} />
              <OrderShippingBox order={order} />
              <Items order={order} />
              {order.payments.length > 0 && <Payments order={order} />}
              <Side order={order} />
              <History order={order} />
            </>}
        </div>
      </div>}
    </SheetContent>
  </Sheet>
}

function Box({ title, children, className, action }: { title: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return <section className={cn('rounded-xl border bg-card', className)}>
    <div className="flex items-center justify-between gap-2 border-b px-4 py-3"><h2 className="font-medium">{title}</h2>{action}</div>
    <div className="p-4">{children}</div>
  </section>
}

function PaymentBox({ order }: { order: AdminOrder }) {
  const s = order.paymentStatus
  const usedBalance = order.balanceUsed ?? 0
  const due = dueOf(order.total, usedBalance)
  const text = s === 'awaiting_shipping_cost' || (s === 'cod' && order.shipping.cost === null) ? `Pembeli memilih ${order.shipping.name}; isi ongkos kirimnya supaya pembeli bisa membayar.`
    : s === 'confirmable' && !order.payments.some((p) => p.status === 'pending') ? `Pembayaran online masuk, tetapi jumlahnya tidak sama dengan ${usedBalance > 0 ? 'sisa bayar' : 'total order'}. Lihat Riwayat, lalu tandai terbayar atau hubungi pembeli.`
    : s === 'confirmable' ? 'Pembeli sudah mengirim konfirmasi pembayaran. Cek mutasi rekening, lalu konfirmasi atau tolak.'
    : s === 'unpaid' ? `Menunggu ${order.paymentMethod === 'online' ? 'pembayaran online' : 'transfer'} ${due === null ? '' : rupiah(due)}${order.expiresAt ? `, expired ${time.format(new Date(order.expiresAt))}` : ''}.`
    : s === 'cod' ? (isCodReturned(s, order.shippingStatus) ? 'Order Bayar di Tempat diretur; tidak ada yang perlu ditagih.' : `Dibayar saat barang diterima${due === null ? '' : ` (${rupiah(due)})`}.`)
    : s === 'paid' ? `Dibayar${order.paidAt ? ` ${time.format(new Date(order.paidAt))}` : ''}.`
    : null
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-medium">Pembayaran</h2><PaymentBadge status={s} />
      <span className="text-sm text-muted-foreground">{DISPLAY_PAYMENT_METHOD_LABELS[order.paymentMethod]}</span></div>
    {text && <p className="text-sm text-muted-foreground">{text}</p>}
    <OrderPaymentActions order={order} />
  </section>
}

function Items({ order }: { order: AdminOrder }) {
  const refunds = order.items.reduce((sum, i) => sum + (i.refund?.amount ?? 0), 0)
  const usedBalance = order.balanceUsed ?? 0
  const due = dueOf(order.total, usedBalance)
  const awaiting = isAwaitingPayment(order.paymentStatus, order.shippingStatus)
  const moneyIn = isMoneyReceived(order.paymentStatus)
  const closedBalance = isBalanceClosed(order.paymentStatus, order.balanceState, order.shippingStatus)
  const lines: [string, ReactNode][] = [
    ['Subtotal', rupiah(order.subtotal)],
    [order.shipping.pickup ? 'Ambil di Toko' : `Ongkos kirim (${order.shipping.name})`, order.shipping.cost === null ? 'Menunggu ongkir' : rupiah(order.shipping.cost)],
    ...(order.discounts.length
      ? order.discounts.map((d) => [`${d.shipping ? 'Diskon ongkir' : 'Diskon'}: ${d.name}${d.code ? ` (${d.code})` : ''}`, `−${rupiah(d.amount)}`] as [string, string])
      : order.discount ? [['Diskon', `−${rupiah(order.discount)}`] as [string, string]] : []),
    ...(order.uniqueCode ? [['Kode unik', signedRupiah(order.uniqueCode)] as [string, string]] : []),
  ]
  return <Tabs defaultValue="items" className="rounded-xl border bg-card">
    <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
      <h2 className="font-medium">Pesanan</h2>
      <TabsList><TabsTrigger value="items">Rincian</TabsTrigger>{allowed('product.cost') && <TabsTrigger value="profit">Laba</TabsTrigger>}</TabsList>
    </div>
    <TabsContent value="items" className="m-0">
      <ul className="divide-y">
        {order.items.map((item, index) => <li key={index} className="flex gap-3 px-4 py-3">
          {item.image ? <img src={`/media/${item.image}`} alt="" className="size-12 shrink-0 rounded-md border object-cover" />
            : <span className="grid size-12 shrink-0 place-items-center rounded-md border bg-muted text-muted-foreground"><ImageOff className="size-4" /></span>}
          <div className="min-w-0 flex-1">
            {item.productCode ? <AdminLink className="font-medium hover:text-primary hover:underline" to={`/admin/product/edit/${item.productCode}`}>{item.name}</AdminLink> : <span className="font-medium">{item.name}</span>}
            <p className="text-xs text-muted-foreground">{[item.bundle && `Paket ${item.bundle}`, item.variant, item.sku && `SKU ${item.sku}`, `${formatNumber(item.grams)} g`].filter(Boolean).join(' · ')}</p>
            {item.preorder && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Pre Order · {preorderLabel(item.preorder)}</p>}
            <p className="text-sm text-muted-foreground">{item.qty} × {rupiah(item.price)}{item.shipped > 0 && item.shipped < item.qty && ` · ${item.shipped} terkirim`}</p>
            <OrderItemRefund order={order} item={item} />
          </div>
          <span className={cn('tabular-nums', item.refund && 'text-muted-foreground line-through')}>{rupiah(item.subtotal)}</span>
        </li>)}
      </ul>
      <dl className="space-y-1.5 border-t px-4 py-3 text-sm">
        {lines.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{value}</dd></div>)}
        <div className="flex justify-between gap-4 border-t pt-2 font-semibold"><dt>Total</dt><dd className="tabular-nums">{order.total === null ? 'Menunggu ongkir' : rupiah(order.total)}</dd></div>
        {usedBalance > 0 && (closedBalance
          ? <div className="flex justify-between gap-4 text-muted-foreground"><dt>Saldo dikembalikan</dt><dd className="tabular-nums">{rupiah(usedBalance)}</dd></div>
          : moneyIn
            ? order.balanceFull
              ? <div className="flex justify-between gap-4 text-primary"><dt>Dibayar penuh dengan saldo</dt><dd className="tabular-nums">{rupiah(usedBalance)}</dd></div>
              : <>
                <div className="flex justify-between gap-4 text-primary"><dt>Saldo dipakai{order.balanceState === 'returned' ? ' (dikembalikan)' : ''}</dt><dd className="tabular-nums">{rupiah(usedBalance)}</dd></div>
                {due !== null && <div className="flex justify-between gap-4"><dt>Dibayar lewat {DISPLAY_PAYMENT_METHOD_LABELS[order.paymentMethod]}</dt><dd className="tabular-nums">{rupiah(due)}</dd></div>}
              </>
            : awaiting
              ? <>
                <div className="flex justify-between gap-4 text-primary"><dt>Saldo dipakai{order.balanceState === 'returned' ? ' (dikembalikan)' : ''}</dt><dd className="tabular-nums">−{rupiah(usedBalance)}</dd></div>
                <div className="flex justify-between gap-4 font-semibold"><dt>Sisa bayar</dt><dd className="tabular-nums">{due === null ? '–' : rupiah(due)}</dd></div>
              </>
              : <div className="flex justify-between gap-4 text-muted-foreground"><dt>Saldo dipakai</dt><dd className="tabular-nums">{rupiah(usedBalance)}</dd></div>)}
        {refunds > 0 && <div className="flex justify-between gap-4 text-destructive"><dt>Refund produk</dt><dd className="tabular-nums">−{rupiah(refunds)}</dd></div>}
      </dl>
    </TabsContent>
    <TabsContent value="profit" className="m-0">
      <ul className="divide-y text-sm">
        {order.items.filter((item) => !item.refund).map((item, index) => <li key={index} className="flex justify-between gap-4 px-4 py-3">
          <div className="min-w-0"><p className="font-medium">{item.name}{item.variant && <span className="font-normal text-muted-foreground"> · {item.variant}</span>}</p>
            <p className="text-muted-foreground">{item.cost === null ? 'Harga modal belum diisi' : `(${rupiah(item.price)} − ${rupiah(item.cost)}) × ${item.qty}`}</p></div>
          <span className="tabular-nums">{item.cost === null ? '–' : rupiah((item.price - item.cost) * item.qty)}</span>
        </li>)}
      </ul>
      <div className="space-y-1 border-t px-4 py-3 text-sm">
        {order.discounts.length > 0 ? order.discounts.map((x, i) => <div key={i} className="flex justify-between gap-3"><span className="text-muted-foreground">{x.shipping ? 'Diskon ongkir' : 'Diskon'}: {x.name}{x.code && ` (${x.code})`}</span><span className="tabular-nums">−{rupiah(x.amount)}</span></div>)
          : order.discount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Diskon</span><span className="tabular-nums">−{rupiah(order.discount)}</span></div>}
        <div className="flex justify-between font-semibold"><span>Laba</span><span className="tabular-nums">{order.profit.missingCost === order.items.length ? '–' : rupiah(order.profit.total)}</span></div>
        {order.profit.missingCost > 0 && <p className="text-xs text-muted-foreground">{order.profit.missingCost} produk tanpa harga modal tidak dihitung.</p>}
      </div>
    </TabsContent>
  </Tabs>
}

function Payments({ order }: { order: AdminOrder }) {
  const STATUS = { pending: 'Menunggu dicek', accepted: 'Diterima', rejected: 'Ditolak' }
  const usedBalance = order.balanceUsed ?? 0
  const due = dueOf(order.total, usedBalance)
  return <Box title="Konfirmasi Pembayaran dari Pembeli">
    <ul className="space-y-4">
      {order.payments.map((p, index) => <li key={index} className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[1fr_auto]">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
          <dt className="text-muted-foreground">Waktu Transfer</dt><dd>{p.transferDate}</dd>
          <dt className="text-muted-foreground">Jumlah</dt><dd className={cn('tabular-nums', due !== null && p.amount !== due && 'font-medium text-destructive')}>{rupiah(p.amount)}{due !== null && p.amount !== due && ` (${usedBalance > 0 ? 'sisa bayar' : 'total'} ${rupiah(due)})`}</dd>
          <dt className="text-muted-foreground">Akun Tujuan</dt><dd>{p.toBank} {p.toNumber} a.n. {p.toName}</dd>
          <dt className="text-muted-foreground">Akun Asal</dt><dd>{p.fromBank} a.n. {p.fromName}</dd>
          <dt className="text-muted-foreground">Status</dt><dd>{STATUS[p.status]} · dikirim {time.format(new Date(p.at))}</dd>
        </dl>
        {p.proof && <a href={`/media/${p.proof}`} target="_blank" rel="noopener" className="block w-32 overflow-hidden rounded-md border" title="Buka bukti transfer">
          <img src={`/media/${p.proof}`} alt="Bukti transfer" className="aspect-square w-full object-cover" /></a>}
      </li>)}
    </ul>
  </Box>
}

function History({ order }: { order: AdminOrder }) {
  return <Box title="Riwayat">
    <ol className="space-y-3 text-sm">
      {[...order.events].reverse().map((event, index) => <li key={index} className="flex gap-3">
        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/60" />
        <div className="min-w-0">
          <p className="wrap-anywhere">{ORDER_EVENT_LABELS[event.type] ?? event.type}{event.actor && <span className="text-muted-foreground"> · {event.actor}</span>}</p>
          {event.detail && <p className="wrap-anywhere whitespace-pre-line text-muted-foreground">{event.detail}</p>}
          <p className="text-xs text-muted-foreground">{time.format(new Date(event.at))}</p>
        </div>
      </li>)}
    </ol>
  </Box>
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-0.5"><p className="text-xs text-muted-foreground">{label}</p><div className="text-sm">{children}</div></div>
}

function Side({ order, sticky = false }: { order: AdminOrder; sticky?: boolean }) {
  const link = `${window.location.origin}${order.invoiceUrl}`
  const wa = whatsappLink(order.buyer.phone)
  return <aside className={cn('space-y-4 rounded-xl border bg-card p-4', sticky && 'lg:sticky lg:top-20 lg:self-start')}>
    <Row label="Waktu Order">{time.format(new Date(order.createdAt))}</Row>
    <Row label="Link Invoice">
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link invoice disalin.'))}><Copy />Salin</Button>
        <Button size="sm" variant="ghost" asChild><a href={order.invoiceUrl} target="_blank" rel="noopener"><ExternalLink />Buka</a></Button>
      </div>
    </Row>
    <Row label="Pelanggan">
      {order.customer ? <AdminLink className="font-medium hover:text-primary hover:underline" to={`/admin/customer/${order.customer.code}/detail`}>{order.buyer.name}</AdminLink>
        : <p className="font-medium">{order.buyer.name}</p>}
      <p className="break-all">{order.buyer.email}</p>
      <p>{wa ? <a className="hover:underline" href={wa} target="_blank" rel="noopener">{order.buyer.phone}</a> : order.buyer.phone}</p>
      <div className="pt-1.5"><OrderWhatsappButton number={order.number} /></div>
    </Row>
    {order.affiliate && <Row label="Afiliasi">
      <p className="font-medium">
        {order.affiliate.name === null
          ? <span className="text-muted-foreground">Akun pelanggan dihapus</span>
          : order.affiliate.customerCode
            ? <AdminLink className="hover:text-primary hover:underline" to={`/admin/customer/${order.affiliate.customerCode}/detail`}>{order.affiliate.name}</AdminLink>
            : order.affiliate.name}
      </p>
      <p className="font-mono text-xs text-muted-foreground">{order.affiliate.code} · {order.affiliate.source === 'coupon' ? `Kupon ${order.affiliate.couponCode ?? ''}`.trim() : 'Link'}</p>
      {order.affiliate.noCommissionReason === 'own_purchase' && <p className="text-xs text-muted-foreground">Pembelian sendiri</p>}
      {order.affiliate.noCommissionReason === 'reseller' && <p className="text-xs text-muted-foreground">Pembelian reseller</p>}
    </Row>}
    {order.dropshipper && <Row label="Dropshipper">{order.dropshipper.name} · {order.dropshipper.phone}</Row>}
    <Row label={order.address ? 'Alamat' : 'Pengiriman'}>
      {order.address ? <><p>{order.address.line}</p><p className="text-muted-foreground">{order.address.region}{order.address.postalCode && ` ${order.address.postalCode}`}</p></> : <p>{order.shippingStatus === 'none' ? 'Produk digital, tanpa pengiriman' : 'Ambil di Toko'}</p>}
    </Row>
    {order.address && <Row label="Kurir">{order.shipping.name}{order.shipping.estimate && ` · ${order.shipping.estimate}`} · {formatNumber(order.shipping.grams)} g</Row>}
    <Row label="Pembayaran">{DISPLAY_PAYMENT_METHOD_LABELS[order.paymentMethod]}{order.paidAt && ` · dibayar ${time.format(new Date(order.paidAt))}`}</Row>
    {order.expiresAt && ['unpaid', 'confirmable', 'awaiting_shipping_cost'].includes(order.paymentStatus) && <Row label="Expired">{time.format(new Date(order.expiresAt))}</Row>}
    <StockRow order={order} />
    {order.digital && <DigitalRow order={order} sentAt={order.digital.sentAt} />}
    <OrderLabelRow order={order} />
    <PrintMarks order={order} />
    {order.note && <Row label="Catatan pembeli"><p className="wrap-anywhere whitespace-pre-line">{order.note}</p></Row>}
    {order.refundReason && <Row label="Alasan refund (pembeli)"><p className="wrap-anywhere whitespace-pre-line">{order.refundReason}</p></Row>}
    {order.refund && <Row label={order.refund.amount === null ? 'Refund ditolak' : 'Refund'}>
      {order.refund.amount !== null && <p className="font-medium tabular-nums">{rupiah(order.refund.amount)}{(order.refund.balance ?? 0) > 0 && <span className="font-normal text-muted-foreground"> (saldo {rupiah(order.refund.balance!)}, uang {rupiah(order.refund.money ?? 0)})</span>}</p>}
      <p className="wrap-anywhere whitespace-pre-line text-muted-foreground">{order.refund.note}</p></Row>}
    <StaffNote order={order} />
  </aside>
}

function OrderLabelRow({ order }: { order: AdminOrder }) {
  return order.labels.length ? <Row label="Label"><OrderLabelPicker number={order.number} labels={order.labels} /></Row> : null
}

function DigitalRow({ order, sentAt }: { order: AdminOrder; sentAt: number | null }) {
  const [open, setOpen] = useState(false)
  const paid = isPaidActive(order.paymentStatus)
  return <Row label="Produk Digital">
    <div className="flex items-center justify-between gap-2">
      <span>{sentAt ? `Dikirim ${time.format(new Date(sentAt))}` : paid ? 'Belum dikirim' : 'Dikirim otomatis saat Terbayar'}</span>
      {paid && allowed('order.shipping') && <Button size="sm" variant="ghost" className="h-7" onClick={() => setOpen(true)}>{sentAt ? 'Kirim Ulang' : 'Kirim'}</Button>}
    </div>
    <ConfirmDialog open={open} onOpenChange={setOpen} confirmLabel="Kirim Email" title="Kirim produk digital ke pembeli?"
      description={`Email berisi file, link, dan catatan produk digital dikirim ke ${order.buyer.email || 'pembeli'}. Pembeli juga bisa membukanya kapan saja di halaman invoice.`}
      onConfirm={async () => {
        await request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}/digital`, 'POST', { sendEmail: true })
        toast.success('Produk digital dikirim.')
      }} />
  </Row>
}

function StockRow({ order }: { order: AdminOrder }) {
  const [open, setOpen] = useState(false)
  const reduced = order.stockStatus === 'reduced'
  const failed = ['failed', 'rejected', 'cancelled', 'expired', 'refunded'].includes(order.paymentStatus)
  const canAct = (reduced || !failed) && allowed('order.edit')
  if (order.po) return <Row label="PO List">
    {allowed('po.view') ? <Link className="text-primary hover:underline" to={`/admin/po/detail/${order.po.code}`}>{order.po.name}</Link> : order.po.name}
    <span className="block text-xs text-muted-foreground">Barang dari produksi PO; stok toko tidak berubah.</span>
  </Row>
  return <Row label="Stok">
    <div className="flex items-center justify-between gap-2">
      <span>{reduced ? 'Telah Dikurangi' : 'Belum Dikurangi'}</span>
      {canAct && <Button size="sm" variant="ghost" className="h-7" onClick={() => setOpen(true)}>{reduced ? 'Kembalikan Stok' : 'Kurangi Stok'}</Button>}
    </div>
    <ConfirmDialog open={open} onOpenChange={setOpen} confirmLabel={reduced ? 'Kembalikan Stok' : 'Kurangi Stok'}
      title={reduced ? 'Kembalikan stok order ini?' : 'Kurangi stok untuk order ini?'}
      description={`${order.items.map((i) => `${i.qty} × ${i.name}${i.variant ? ` (${i.variant})` : ''}`).join(', ')} ${reduced ? 'ditambahkan kembali ke' : 'diambil dari'} stok. Tercatat di Riwayat Stok.`}
      onConfirm={async () => {
        await request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}/stock`, 'POST', { action: reduced ? 'restore' : 'reduce' })
        toast.success(reduced ? 'Stok dikembalikan.' : 'Stok dikurangi.')
      }} />
  </Row>
}

function PrintMarks({ order }: { order: AdminOrder }) {
  const toggle = async (kind: (typeof KINDS)[number]) => {
    try { await request('/api/admin/shopkit/orders/print-marks', 'POST', { numbers: [order.number], kind, printed: !order.printed[kind] }) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengubah tanda print.') }
  }
  return <Row label="Status Print">
    <ul className="space-y-1">{KINDS.map((kind) => <li key={kind} className="flex items-center justify-between gap-2">
      <span>{PRINT_LABELS[kind]}: <span className={order.printed[kind] ? 'font-medium' : 'text-muted-foreground'}>{order.printed[kind] ? 'Sudah' : 'Belum'}</span></span>
      <Button size="sm" variant="ghost" className="h-7" onClick={() => void toggle(kind)}>{order.printed[kind] ? 'Tandai Belum Print' : 'Tandai Sudah Print'}</Button>
    </li>)}</ul>
  </Row>
}

function StaffNote({ order }: { order: AdminOrder }) {
  const [note, setNote] = useState(order.staffNote)
  const [busy, setBusy] = useState(false)
  useEffect(() => setNote(order.staffNote), [order.staffNote])
  async function save() {
    setBusy(true)
    try { await request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}/note`, 'PUT', { note }); toast.success('Catatan disimpan.') }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan catatan.') } finally { setBusy(false) }
  }
  if (!allowed('order.edit')) return note ? <Row label="Catatan staf"><p className="whitespace-pre-line">{note}</p></Row> : null
  return <Row label="Catatan staf">
    <Textarea rows={3} maxLength={STAFF_NOTE_MAX} placeholder="Hanya terlihat oleh staf." value={note} onChange={(e) => setNote(e.target.value)} />
    {note !== order.staffNote && <Button size="sm" className="mt-2" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan Catatan</Button>}
  </Row>
}

/** Duplikat: copies the order into a new draft and opens it. */
function DuplicateButton({ number }: { number: string }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  return <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
    setBusy(true)
    try {
      const draft = await request<{ number: string; skipped: number }>(`/api/admin/shopkit/orders/${encodeURIComponent(number)}/duplicate`, 'POST')
      toast.success(draft.skipped ? `Draft #${draft.number} dibuat. ${draft.skipped} barang dilewati karena produknya sudah dihapus.` : `Draft #${draft.number} dibuat.`)
      await navigate(`/admin/order/draft/edit/${draft.number}`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal menduplikat order.')
      setBusy(false)
    }
  }}>{busy ? <Loader2 className="animate-spin" /> : <CopyPlus />}Duplikat</Button>
}
