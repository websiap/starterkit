/** @jsxImportSource react */
// Home: sales today and this week, orders needing action, low stock, and the setup checklist while a step is left.
import { allowed, currentAccess } from '../access-client'
import { DeliveryNotice } from './DeliveryNotice'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ChevronRight, Circle } from 'lucide-react'
import { formatNumber, rupiah } from '../format'
import type { HomeView } from '../report'
import type { StockRow } from '../contract'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { useSiteTitle } from '@/ui/site'
import type { GeneralSettings } from '../contract'
import type { CourierSummary, ShippingSettings } from '../shipping'
import type { PaymentSettings } from '../payment'
import type { ListPage } from '@/features/list/contract'

type Step = { label: string; done: boolean; to?: string; note?: string }

export default function Home() {
  const title = useSiteTitle()
  const seesProducts = allowed('product.view'), seesOrders = allowed('order.view'), seesSales = allowed('report.sales'), seesPoints = allowed('point.view'), seesPayout = allowed('affiliate.payout')
  const { data } = useQuery<GeneralSettings>({ queryKey: ['/api/admin/shopkit/general'] })
  const { data: couriers } = useQuery<CourierSummary[]>({ queryKey: ['/api/admin/shopkit/couriers'] })
  const { data: shipping } = useQuery<ShippingSettings>({ queryKey: ['/api/admin/shopkit/shipping'] })
  const { data: payment } = useQuery<PaymentSettings>({ queryKey: ['/api/admin/shopkit/payment'] })
  const { data: products } = useQuery<ListPage<unknown>>({ queryKey: ['/api/admin/shopkit/products'], enabled: seesProducts })
  const steps: Step[] = [
    { label: 'Isi nama dan alamat toko', done: !!data?.storeAddress.trim() && !!data.storeDistrict, to: '/admin/store/general' },
    { label: 'Tambahkan produk pertama', done: (products?.total ?? 0) > 0, to: '/admin/product/new' },
    { label: 'Atur ongkos kirim', done: !!couriers?.some((c) => !c.hidden) || !!shipping?.pickup, to: '/admin/store/shipping' },
    { label: 'Atur pembayaran', done: (!!payment?.bankTransfer && payment.accounts.length > 0) || !!payment?.cod, to: '/admin/store/payment' },
  ]
  const { data: figures } = useQuery<HomeView>({ queryKey: ['/api/admin/shopkit/home'] })
  const { data: stock } = useQuery<ListPage<StockRow>>({ queryKey: ['/api/admin/shopkit/inventory?sort=stock&size=6'], enabled: seesProducts })
  const low = (stock?.items ?? []).filter((r) => r.stock <= LOW_STOCK)
  const ready = steps.every((s) => s.done)
  const needs = [
    { label: 'Bisa Dikonfirmasi', hint: 'Pembeli sudah kirim konfirmasi transfer', count: figures?.needs?.confirmable, to: '/admin/order/list?payment=confirmable' },
    { label: 'Belum Dikirim', hint: 'Sudah dibayar atau Bayar di Tempat', count: figures?.needs?.unshipped, to: '/admin/order/list?tab=unshipped' },
    { label: 'Ingin Refund', hint: 'Pembeli meminta refund', count: figures?.needs?.refund, to: '/admin/order/list?payment=refund_requested' },
  ]
  const waitingRedemptions = seesPoints && typeof figures?.redemptionsWaiting === 'number' ? figures.redemptionsWaiting : null
  const waitingPayouts = seesPayout && typeof figures?.payoutsWaiting === 'number' ? figures.payoutsWaiting : null
  return <div className="space-y-6">
    <PageHeader title="Home" description={`Ringkasan ${title}.`} />
    {figures?.delivery && <DeliveryNotice setup={figures.delivery} />}
    {!seesProducts && !seesOrders && !seesSales && waitingRedemptions === null && waitingPayouts === null && <p className="text-sm text-muted-foreground">Pilih menu di samping untuk mulai bekerja.</p>}
    {seesSales && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Figure label="Penjualan hari ini" value={figures?.today ? rupiah(figures.today.total) : '…'} note={figures?.today && `${formatNumber(figures.today.orders)} order${figures.today.balanceUsed > 0 ? ` · ${rupiah(figures.today.balanceUsed)} saldo` : ''}`} />
      <Figure label="Penjualan minggu ini" value={figures?.week ? rupiah(figures.week.total) : '…'} note={figures?.week && `${formatNumber(figures.week.orders)} order sejak Senin${figures.week.balanceUsed > 0 ? ` · ${rupiah(figures.week.balanceUsed)} saldo` : ''}`} />
      <Link to="/admin/report/sales" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm font-medium hover:bg-muted/50 lg:col-span-2">
        Lihat Laporan Penjualan<ChevronRight className="size-4 text-muted-foreground" /></Link>
    </div>}
    <div className="grid gap-6 lg:grid-cols-2">
      {(seesOrders || waitingRedemptions !== null || waitingPayouts !== null) && <Card>
        <CardHeader><CardTitle>Perlu tindakan</CardTitle><CardDescription>Hal yang menunggu staf.</CardDescription></CardHeader>
        <CardContent className="divide-y p-0">
          {seesOrders && needs.map((n) => <Link key={n.label} to={n.to} className="flex items-center gap-3 px-6 py-3 text-sm hover:bg-muted/50">
            <div className="min-w-0 flex-1"><p className="font-medium">{n.label}</p><p className="text-muted-foreground">{n.hint}</p></div>
            <span className={n.count ? 'rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-primary-foreground tabular-nums' : 'text-muted-foreground tabular-nums'}>{n.count ?? '…'}</span>
            <ChevronRight className="size-4 text-muted-foreground" /></Link>)}
          {waitingRedemptions !== null && <Link to="/admin/customer/redemption?status=waiting" className="flex items-center gap-3 px-6 py-3 text-sm hover:bg-muted/50">
            <div className="min-w-0 flex-1"><p className="font-medium">Penukaran Hadiah</p><p className="text-muted-foreground">Permintaan penukaran poin menunggu diproses</p></div>
            <span className={waitingRedemptions ? 'rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-primary-foreground tabular-nums' : 'text-muted-foreground tabular-nums'}>{waitingRedemptions}</span>
            <ChevronRight className="size-4 text-muted-foreground" /></Link>}
          {waitingPayouts !== null && <Link to="/admin/affiliate/payout" className="flex items-center gap-3 px-6 py-3 text-sm hover:bg-muted/50">
            <div className="min-w-0 flex-1"><p className="font-medium">Pencairan Komisi</p><p className="text-muted-foreground">{formatNumber(waitingPayouts)} afiliator menunggu dicairkan</p></div>
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-primary-foreground tabular-nums">{formatNumber(waitingPayouts)}</span>
            <ChevronRight className="size-4 text-muted-foreground" /></Link>}
        </CardContent>
      </Card>}
      {seesProducts && <Card>
        <CardHeader><CardTitle>Stok menipis</CardTitle><CardDescription>Stok {LOW_STOCK} atau kurang, dari produk yang stoknya dihitung.</CardDescription></CardHeader>
        <CardContent className="p-0">{!stock ? <p className="px-6 pb-6 text-sm text-muted-foreground">Memuat…</p>
          : low.length === 0 ? <p className="px-6 pb-6 text-sm text-muted-foreground">Semua stok aman.</p>
          : <ul className="divide-y">{low.map((r) => <li key={r.id}><Link to={`/admin/product/edit/${r.product_code}`} className="flex items-center gap-3 px-6 py-3 text-sm hover:bg-muted/50">
            {r.stock <= 0 && <AlertTriangle className="size-4 text-destructive" aria-label="Habis" />}
            <span className="min-w-0 flex-1 truncate"><span className="font-medium">{r.product_name}</span>{!/^[*\s/]+$/.test(r.rule) && <span className="text-muted-foreground"> · {r.rule}</span>}</span>
            <span className={r.stock <= 0 ? 'font-semibold text-destructive tabular-nums' : 'tabular-nums'}>{formatNumber(r.stock)}</span></Link></li>)}
            <li><Link to="/admin/product/inventory" className="block px-6 py-3 text-sm text-primary hover:underline">Kelola Stok</Link></li></ul>}</CardContent>
      </Card>}
    </div>
    {!ready && currentAccess().full && <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Siapkan toko</CardTitle>
        <CardDescription>Langkah-langkah sebelum toko bisa menerima order.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-3">
          {steps.map((step) => <li key={step.label} className="flex items-center gap-3 text-sm">
            {step.done ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Selesai" /> : <Circle className="size-5 text-muted-foreground" aria-label="Belum" />}
            {step.to && !step.done ? <Link className="font-medium underline-offset-4 hover:underline" to={step.to}>{step.label}</Link>
              : <span className={step.done ? 'text-muted-foreground line-through' : ''}>{step.label}</span>}
            {step.note && <span className="ml-auto rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">{step.note}</span>}
          </li>)}
        </ol>
      </CardContent>
    </Card>}
  </div>
}

const LOW_STOCK = 5

function Figure({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return <div className="rounded-xl border bg-card p-4">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
  </div>
}
