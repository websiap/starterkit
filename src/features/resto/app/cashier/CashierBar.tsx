/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ClipboardList, Clock, Monitor, Plus, Wallet } from 'lucide-react'
import { Link, matchPath, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Skeleton } from '@/ui/components/skeleton'
import { today } from '../dates'
import { useCustomerScreen } from './customerScreen'
import type { BillSummary, MeOutlet, OutletReport } from '../../contract'
import { rupiah } from '../format'
import { useFallbackInterval } from '../live'
import { Disconnected } from '../ActiveOutlet'
import { CashDialog, OpenShiftDialog, useCurrentShift } from '../shift/ShiftDialogs'
import { BILL_STATUS_LABELS, SERVICE_TYPE_LABELS } from './labels'
import { METHOD_LABELS } from './PaymentDialog'

/** True on the one-screen cashier (`/app/resto/o/:id/cashier`), not its receipt page. */
export const isCashierPath = (pathname: string) => !!matchPath('/app/resto/o/:outletId/cashier', pathname)

export function useOnCashier() {
  return isCashierPath(useLocation().pathname)
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

/**
 * The cashier's top bar, left to right: the shift (with today's sales for supervisors and company admins), open orders,
 * cash in or out, and a new order last. Each opens a dialog over the cashier; the full page is one button away.
 * On phones it must fit 360 px (a wider bar widens the whole page and cuts off its dialogs): short labels, and cash and
 * the customer screen's link are left out (cash is in the shift dialog).
 */
export function CashierBar({ outlet, live }: { outlet: MeOutlet; live: boolean }) {
  const o = `/app/resto/o/${outlet.id}`
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const shift = useCurrentShift(outlet.id)
  const poll = useFallbackInterval()
  const open = useQuery<{ bills: BillSummary[] }>({ queryKey: [`/api/resto/outlets/${outlet.id}/bills`], refetchInterval: poll })
  const display = useCustomerScreen(outlet.id)
  const [cash, setCash] = useState(false)
  const [shown, setShown] = useState<'shift' | 'orders' | 'open-shift' | null>(null)
  const current = shift.data?.recap?.shift ?? null
  const unpaid = open.data?.bills.filter((b) => b.status === 'OPEN').length ?? 0
  const managing = outlet.role === 'company_admin' || outlet.role === 'supervisor'
  return <div className="flex min-w-0 items-center gap-0.5 text-sm md:gap-1" aria-label="Aksi cepat kasir">
    {!live && <Disconnected compact />}
    <Button variant="ghost" size="sm" className="min-w-0 max-md:shrink max-md:px-2" onClick={() => setShown(current ? 'shift' : 'open-shift')}>
      <Clock className={current && live ? undefined : 'max-md:hidden'} />{current ? <span className="truncate"><span className="hidden lg:inline">Shift {current.number.slice(-2)} · </span><span className="max-md:sr-only">sejak </span>{time(current.openedAt)}</span> : <span className="truncate text-destructive"><span className="md:hidden">Buka shift</span><span className="max-md:hidden">Shift belum dibuka</span></span>}
    </Button>
    <Button variant="ghost" size="sm" className="max-md:px-2" onClick={() => setShown('orders')}>
      <ClipboardList /><span className="max-md:sr-only">Pesanan terbuka</span>{unpaid ? <Badge className="ml-0.5 px-1.5">{unpaid}</Badge> : null}
    </Button>
    {current && <Button variant="ghost" size="sm" className="max-md:hidden" onClick={() => setCash(true)}><Wallet /><span>Kas</span></Button>}
    {display.config?.enabled && display.screens.length > 1 && <Select value={String(display.screenId ?? 'all')} onValueChange={(v) => display.choose(v === 'all' ? null : Number(v))}>
      {/* Below xl an icon that takes the link's place, so the bar is no wider than with one screen. */}
      <SelectTrigger size="sm" className="max-xl:w-9 max-xl:justify-center max-xl:px-0 max-xl:[&>svg:last-child]:hidden xl:w-36" aria-label="Layar pelanggan di depan perangkat ini" title="Layar pelanggan di depan perangkat ini">
        <Monitor className="xl:hidden" /><span className="truncate max-xl:hidden"><SelectValue /></span>
      </SelectTrigger>
      <SelectContent><SelectItem value="all">Semua layar</SelectItem>{display.screens.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent>
    </Select>}
    {display.config?.enabled && <Button asChild variant="ghost" size="sm" className={display.screens.length > 1 ? 'max-xl:hidden' : 'max-md:hidden'}>
      <a href="/layar" target="_blank" rel="noreferrer" title="Buka Layar Pelanggan"><Monitor /><span className="hidden xl:inline">Layar pelanggan</span></a>
    </Button>}
    {/* The main action, always last; off while the cashier is already on a new order. */}
    <Button size="sm" className="md:ml-1" aria-label="Pesanan baru" disabled={!params.get('bill')} onClick={() => navigate(`${o}/cashier`, { replace: true })}><Plus /><span className="max-md:hidden">Pesanan baru</span><span className="md:hidden">Baru</span></Button>
    {cash && current && <CashDialog outletId={outlet.id} shiftId={current.id} kind="IN" onClose={() => setCash(false)} />}
    {shown === 'open-shift' && <OpenShiftDialog outletId={outlet.id} onDone={() => setShown(null)} onClose={() => setShown(null)} />}
    {shown === 'shift' && current && <QuickDialog title={`Shift ${current.number}`} description={`Dibuka ${time(current.openedAt)} dengan modal ${rupiah(current.openingFloat)}.`}
      page={`${o}/shift`} pageLabel="Rekap dan tutup shift" onClose={() => setShown(null)}>
      {managing && <TodaySales outletId={outlet.id} timeZone={outlet.timezone} />}
      {!!shift.data?.recap?.movements.length && <div className="space-y-1"><div className="text-xs font-medium text-muted-foreground">Kas terakhir</div>
        <ul className="divide-y text-sm">{shift.data.recap.movements.slice(-5).map((m) => <li key={m.id} className="flex justify-between gap-2 py-1.5">
          <span>{m.kind === 'IN' ? 'Masuk' : 'Keluar'} · {m.reason}</span><span className="tabular-nums">{rupiah(m.amount)}</span></li>)}</ul></div>}
      <Button variant="outline" className="justify-self-start" onClick={() => { setShown(null); setCash(true) }}><Wallet />Catat kas</Button>
    </QuickDialog>}
    {shown === 'orders' && <QuickDialog title="Pesanan terbuka" description="Ketuk pesanan untuk membukanya di kasir." page={`${o}/orders`} pageLabel="Lihat per meja" onClose={() => setShown(null)}>
      <OpenOrders outletId={outlet.id} bills={open.data?.bills ?? null} onPick={() => setShown(null)} />
    </QuickDialog>}
  </div>
}

function QuickDialog({ title, description, page, pageLabel, onClose, children }: { title: string; description: string; page: string; pageLabel: string; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
    <DialogContent className="max-h-[85dvh] grid-cols-1 overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <div className="grid grid-cols-1 gap-3">{children}</div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Tutup</Button>
        <Button asChild><Link to={page}>{pageLabel}<ArrowRight /></Link></Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function OpenOrders({ outletId, bills, onPick }: { outletId: number; bills: BillSummary[] | null; onPick: () => void }) {
  const navigate = useNavigate()
  if (!bills) return <Skeleton className="h-24 w-full" />
  if (!bills.length) return <p className="text-sm text-muted-foreground">Tidak ada pesanan terbuka.</p>
  return <ul className="divide-y rounded-md border">{bills.map((b) => <li key={b.id}>
    <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
      onClick={() => { onPick(); navigate(`/app/resto/o/${outletId}/cashier?bill=${b.id}`, { replace: true }) }}>
      <span className="min-w-0"><span className="block font-mono font-medium">{b.number}</span>
        <span className="block truncate text-xs text-muted-foreground">{b.tableLabel ? `Meja ${b.tableLabel}` : SERVICE_TYPE_LABELS[b.serviceType]}{b.customerName ? ` · ${b.customerName}` : ''}</span></span>
      <span className="flex shrink-0 items-center gap-2 max-sm:flex-col max-sm:items-end max-sm:gap-1"><Badge variant={b.status === 'OPEN' ? 'outline' : 'secondary'}>{b.status === 'OPEN' ? 'Belum bayar' : BILL_STATUS_LABELS[b.status]}</Badge><span className="tabular-nums font-medium">{rupiah(b.total)}</span></span>
    </button>
  </li>)}</ul>
}

function TodaySales({ outletId, timeZone }: { outletId: number; timeZone: string }) {
  const date = today(timeZone)
  const report = useQuery<OutletReport>({ queryKey: [`/api/resto/outlets/${outletId}/reports?from=${date}&to=${date}`], staleTime: 0 })
  if (report.isPending) return <Skeleton className="h-24 w-full" />
  if (report.isError) return <p className="text-sm text-destructive">{report.error.message}</p>
  const t = report.data.totals
  return <div className="grid gap-2">
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Penjualan hari ini</div><div className="text-xl font-semibold tabular-nums">{rupiah(t.sales)}</div></div>
      <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Pesanan lunas</div><div className="text-xl font-semibold tabular-nums">{t.billCount}</div></div>
    </div>
    {t.payments.length > 0 && <ul className="divide-y text-sm">{t.payments.map((p) => <li key={p.method} className="flex justify-between py-1.5"><span>{METHOD_LABELS[p.method]}</span><span className="tabular-nums">{rupiah(p.amount)}</span></li>)}</ul>}
  </div>
}
