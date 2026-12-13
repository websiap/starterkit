/** @jsxImportSource react */
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChefHat, ClipboardList, Monitor, Receipt } from 'lucide-react'
import { Link, Navigate, useOutletContext } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import type { Workspace } from '@/ui/shared'
import { ROLE_LABELS, type BillSummary, type Checklist, type MeCompany, type MeOutlet, type OutletReport, type OutletScreen } from '../contract'
import { useMe } from './ActiveOutlet'
import { rupiah } from './format'
import { activeOutlet, setMe } from './navState'
import { METHOD_LABELS } from './cashier/PaymentDialog'
import { useCurrentShift } from './shift/ShiftDialogs'
import RestoHome from './RestoHome'

const today = () => new Date().toLocaleDateString('en-CA')
const ONLINE_MS = 3 * 60_000

/** `/app`: the Beranda of the outlet last opened, or the outlet picker and setup when there is none. */
export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const me = useMe()
  useEffect(() => { if (me.data) setMe(me.data) }, [me.data])
  const active = me.data ? activeOutlet(me.data) : null
  if (active) return <Navigate to={`/app/resto/o/${active.outlet.id}`} replace />
  return <div className="max-w-5xl space-y-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Halo, {user.display_name || user.username}.</h1>
    {me.isPending && <Skeleton className="h-40 w-full" />}
    {me.isError && <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>}
    {me.data && <RestoHome />}
  </div>
}

/** An outlet's Beranda: a greeting with the outlet and role, one primary CTA, and live operational cards. */
export function OutletDay({ company, outlet, onSetup }: { company: MeCompany; outlet: MeOutlet; onSetup: () => void }) {
  const { user } = useOutletContext<Workspace>()
  const managing = outlet.role === 'company_admin' || outlet.role === 'supervisor'
  const selling = managing || outlet.role === 'cashier'

  return <div className="max-w-5xl space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Halo, {user.display_name || user.username}.</h1>
        <p className="text-sm text-muted-foreground">{company.name} · {outlet.code} · {outlet.name} · {ROLE_LABELS[outlet.role]}</p>
      </div>
      {selling
        ? <Button asChild size="lg"><Link to={`/app/resto/o/${outlet.id}/cashier`}><Receipt />Buka kasir</Link></Button>
        : <Button asChild size="lg"><Link to={`/app/resto/o/${outlet.id}/orders`}><ClipboardList />Pantau pesanan</Link></Button>}
    </div>
    {!outlet.active && <Alert role="status"><AlertDescription>Outlet ini nonaktif.</AlertDescription></Alert>}
    <Today outlet={outlet} onSetup={onSetup} />
  </div>
}

function Today({ outlet, onSetup }: { outlet: MeOutlet; onSetup: () => void }) {
  const managing = outlet.role === 'company_admin' || outlet.role === 'supervisor'
  const selling = managing || outlet.role === 'cashier'
  const base = `/api/resto/outlets/${outlet.id}`
  const open = useQuery<{ bills: BillSummary[] }>({ queryKey: [`${base}/bills`], enabled: selling, refetchInterval: 30_000 })
  const shift = useCurrentShift(outlet.id)
  const date = today()
  const report = useQuery<OutletReport>({ queryKey: [`${base}/reports?from=${date}&to=${date}`], enabled: managing })
  const screens = useQuery<{ screens: OutletScreen[] }>({ queryKey: [`${base}/screens`], enabled: managing, refetchInterval: 30_000 })
  const checklist = useQuery<{ checklist: Checklist }>({ queryKey: [`${base}/checklist`], enabled: managing })
  const c = checklist.data?.checklist
  const openBills = open.data?.bills.filter((b) => b.status === 'OPEN') ?? []
  const unpaid = openBills.reduce((sum, b) => sum + b.total, 0)

  const now = Date.now()
  const activeScreens = screens.data?.screens.filter((s) => !s.revoked) ?? []
  const onlineScreens = activeScreens.filter((s) => s.lastSeenAt !== null && now - Date.parse(s.lastSeenAt) < ONLINE_MS)

  return <div className="space-y-4">
    {c && !(c.menu && c.firstSale) && <Alert role="status"><AlertDescription className="flex flex-wrap items-center gap-3">
      Outlet ini belum selesai disiapkan{c.menu ? '' : ': belum ada menu yang dijual'}.
      <Button size="sm" onClick={onSetup}>Lanjutkan penyiapan</Button>
    </AlertDescription></Alert>}

    <div className="grid gap-4 sm:grid-cols-2">
      {managing && <Card>
        <CardHeader><CardDescription>Penjualan hari ini</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{report.data ? rupiah(report.data.totals.sales) : report.isError ? '—' : '…'}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          {report.data && <p>{report.data.totals.billCount} transaksi lunas{report.data.totals.payments.length ? ` · ${report.data.totals.payments.map((p) => `${METHOD_LABELS[p.method]} ${rupiah(p.amount)}`).join(' · ')}` : ''}.</p>}
          {report.isError && <p>{report.error.message}</p>}
          <Button asChild variant="outline" size="sm"><Link to={`/app/resto/o/${outlet.id}/report`}>Buka laporan</Link></Button>
        </CardContent>
      </Card>}

      {selling && <Card>
        <CardHeader><CardDescription>Pesanan belum dibayar</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{open.data ? openBills.length : '…'}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>{openBills.length ? `Total ${rupiah(unpaid)} menunggu pembayaran.` : 'Tidak ada pesanan yang menunggu pembayaran.'}</p>
          <Button asChild variant="outline" size="sm"><Link to={`/app/resto/o/${outlet.id}/orders`}>Pantau pesanan</Link></Button>
        </CardContent>
      </Card>}

      {selling && <Card>
        <CardHeader><CardDescription>Shift Anda</CardDescription>
          <CardTitle className="flex items-center gap-2 text-xl">{shift.isPending ? '…' : shift.data?.recap ? <>Buka <Badge variant="outline" className="font-mono">{shift.data.recap.shift.number}</Badge></> : 'Belum dibuka'}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>{shift.data?.recap ? `Sejak ${new Date(shift.data.recap.shift.openedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}, modal ${rupiah(shift.data.recap.shift.openingFloat)}.` : 'Buka shift sebelum menerima pembayaran.'}</p>
          <Button asChild variant="outline" size="sm"><Link to={`/app/resto/o/${outlet.id}/shift`}>{shift.data?.recap ? 'Kelola shift' : 'Buka shift'}</Link></Button>
        </CardContent>
      </Card>}

      {managing && <Card>
        <CardHeader><CardDescription>Perangkat layar</CardDescription>
          <CardTitle className="flex items-center gap-2 text-xl">
            {screens.isPending ? '…' : activeScreens.length === 0
              ? 'Belum terpasang'
              : <>
                <span className="tabular-nums">{onlineScreens.length}/{activeScreens.length} online</span>
                {onlineScreens.length < activeScreens.length && <Badge variant="secondary">{activeScreens.length - onlineScreens.length} offline</Badge>}
              </>}
          </CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>{activeScreens.length === 0 ? 'Pasangkan TV dapur, layar pelayan, atau layar pelanggan tanpa login.' : `${activeScreens.length} perangkat terhubung di outlet ini.`}</p>
          <Button asChild variant="outline" size="sm"><Link to={`/app/resto/o/${outlet.id}/screens`}><Monitor />Kelola layar</Link></Button>
        </CardContent>
      </Card>}

      {outlet.role === 'kitchen' && <Card className="sm:col-span-2">
        <CardHeader><CardTitle>Antrean dapur</CardTitle><CardDescription>Pesanan masuk tampil di layar Dapur, dengan bunyi saat ada yang baru.</CardDescription></CardHeader>
        <CardContent><Button asChild><Link to={`/app/resto/o/${outlet.id}/orders?tab=kitchen`}><ChefHat />Buka antrean dapur</Link></Button></CardContent>
      </Card>}
    </div>
  </div>
}
