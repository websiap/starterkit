/** @jsxImportSource react */
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BarChart3, ClipboardList, Clock, Wallet } from 'lucide-react'
import { Link, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Skeleton } from '@/ui/components/skeleton'
import { useSidebar } from '@/ui/components/sidebar'
import type { BillSummary, CashKind, MeOutlet, OutletReport } from '../../contract'
import { rupiah } from '../format'
import { useFallbackInterval } from '../live'
import { CashDialog, OpenShiftDialog, useCurrentShift } from '../shift/ShiftDialogs'
import { BILL_STATUS_LABELS, SERVICE_TYPE_LABELS } from './labels'
import { METHOD_LABELS } from './PaymentDialog'

const FOCUS = 'resto.focus'

/** True on the one-screen cashier (`/app/resto/o/:id/cashier`), not its receipt or bill pages. */
export function useOnCashier() {
  const { pathname } = useLocation()
  return !!matchPath('/app/resto/o/:outletId/cashier', pathname)
}

/**
 * Focus mode for the cashier: the sidebar folds while the cashier screen is open and comes back afterwards. The state
 * before is kept in sessionStorage, so a reload on the cashier screen still restores it on leaving.
 */
export function useCashierFocus() {
  const onCashier = useOnCashier()
  const { open, setOpen, isMobile } = useSidebar()
  useEffect(() => {
    if (isMobile) return
    let folded = false
    try { folded = sessionStorage.getItem(FOCUS) === '1' } catch { /* private mode */ }
    if (onCashier && open && !folded) { try { sessionStorage.setItem(FOCUS, '1') } catch { /* private mode */ } setOpen(false) }
    if (!onCashier && folded) { try { sessionStorage.removeItem(FOCUS) } catch { /* private mode */ } setOpen(true) }
  }, [onCashier, isMobile])
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

/** The cashier's quick actions in the top bar. Each opens a dialog over the cashier screen; the full page is one button away. */
export function CashierBar({ outlet, live }: { outlet: MeOutlet; live: boolean }) {
  const o = `/app/resto/o/${outlet.id}`
  const shift = useCurrentShift(outlet.id)
  const poll = useFallbackInterval()
  const open = useQuery<{ bills: BillSummary[] }>({ queryKey: [`/api/resto/outlets/${outlet.id}/bills`], refetchInterval: poll })
  const [cash, setCash] = useState<CashKind | null>(null)
  const [shown, setShown] = useState<'shift' | 'orders' | 'report' | 'open-shift' | null>(null)
  const current = shift.data?.recap?.shift ?? null
  const unpaid = open.data?.bills.filter((b) => b.status === 'OPEN').length ?? 0
  const managing = outlet.role === 'company_admin' || outlet.role === 'supervisor'
  return <div className="flex min-w-0 items-center gap-1 text-sm" aria-label="Aksi cepat kasir">
    <Button variant="ghost" size="sm" className="min-w-0" onClick={() => setShown(current ? 'shift' : 'open-shift')}>
      <Clock />{current ? <span className="truncate"><span className="hidden lg:inline">Shift {current.number.slice(-2)} · </span>sejak {time(current.openedAt)}</span> : <span className="text-destructive">Shift belum dibuka</span>}
    </Button>
    <Button variant="ghost" size="sm" onClick={() => setShown('orders')}>
      <ClipboardList /><span className="hidden md:inline">Pesanan terbuka</span>{unpaid ? <Badge className="ml-0.5 px-1.5">{unpaid}</Badge> : null}
    </Button>
    {current && <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><Wallet /><span className="hidden md:inline">Kas</span></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setCash('IN')}>Kas masuk</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setCash('OUT')}>Kas keluar</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setShown('shift')}>Ringkasan shift</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>}
    {managing && <Button variant="ghost" size="sm" onClick={() => setShown('report')}><BarChart3 /><span className="hidden md:inline">Laporan</span></Button>}
    <Badge variant={live ? 'outline' : 'destructive'} className="ml-1" title={live ? 'Perubahan tampil otomatis.' : 'Koneksi langsung terputus. Data diperbarui tiap 30 detik.'}>{live ? 'Live' : 'Terputus'}</Badge>
    {cash && current && <CashDialog outletId={outlet.id} shiftId={current.id} kind={cash} onClose={() => setCash(null)} />}
    {shown === 'open-shift' && <OpenShiftDialog outletId={outlet.id} onDone={() => setShown(null)} onClose={() => setShown(null)} />}
    {shown === 'shift' && current && <QuickDialog title={`Shift ${current.number}`} description={`Dibuka ${time(current.openedAt)} dengan modal ${rupiah(current.openingFloat)}. Total penjualan terlihat saat menutup shift.`}
      page={`${o}/shift`} pageLabel="Rekap dan tutup shift" onClose={() => setShown(null)}>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => { setShown(null); setCash('IN') }}><Wallet />Kas masuk</Button>
        <Button variant="outline" onClick={() => { setShown(null); setCash('OUT') }}><Wallet />Kas keluar</Button>
      </div>
      {!!shift.data?.recap?.movements.length && <ul className="divide-y text-sm">{shift.data.recap.movements.slice(-5).map((m) => <li key={m.id} className="flex justify-between gap-2 py-1.5">
        <span>{m.kind === 'IN' ? 'Masuk' : 'Keluar'} · {m.reason}</span><span className="tabular-nums">{rupiah(m.amount)}</span></li>)}</ul>}
    </QuickDialog>}
    {shown === 'orders' && <QuickDialog title="Pesanan terbuka" description="Ketuk pesanan untuk membukanya di kasir." page={`${o}/orders`} pageLabel="Lihat per meja" onClose={() => setShown(null)}>
      <OpenOrders outletId={outlet.id} bills={open.data?.bills ?? null} onPick={() => setShown(null)} />
    </QuickDialog>}
    {shown === 'report' && <QuickDialog title="Penjualan hari ini" description="Pesanan yang sudah lunas hari ini di outlet ini." page={`${o}/report`} pageLabel="Buka laporan" onClose={() => setShown(null)}>
      <TodaySales outletId={outlet.id} />
    </QuickDialog>}
  </div>
}

function QuickDialog({ title, description, page, pageLabel, onClose, children }: { title: string; description: string; page: string; pageLabel: string; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <div className="grid gap-3">{children}</div>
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
      <span className="flex shrink-0 items-center gap-2"><Badge variant={b.status === 'OPEN' ? 'outline' : 'secondary'}>{b.status === 'OPEN' ? 'Belum bayar' : BILL_STATUS_LABELS[b.status]}</Badge><span className="tabular-nums font-medium">{rupiah(b.total)}</span></span>
    </button>
  </li>)}</ul>
}

function TodaySales({ outletId }: { outletId: number }) {
  const date = new Date().toLocaleDateString('en-CA')
  const report = useQuery<OutletReport>({ queryKey: [`/api/resto/outlets/${outletId}/reports?from=${date}&to=${date}`], staleTime: 0 })
  if (report.isPending) return <Skeleton className="h-24 w-full" />
  if (report.isError) return <p className="text-sm text-destructive">{report.error.message}</p>
  const t = report.data.totals
  return <div className="grid gap-2">
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Penjualan</div><div className="text-xl font-semibold tabular-nums">{rupiah(t.sales)}</div></div>
      <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">Pesanan lunas</div><div className="text-xl font-semibold tabular-nums">{t.billCount}</div></div>
    </div>
    {t.payments.length > 0 && <ul className="divide-y text-sm">{t.payments.map((p) => <li key={p.method} className="flex justify-between py-1.5"><span>{METHOD_LABELS[p.method]}</span><span className="tabular-nums">{rupiah(p.amount)}</span></li>)}</ul>}
  </div>
}
