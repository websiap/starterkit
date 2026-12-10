/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import type { Checklist, MeCompany, MeOutlet } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import { homeScreen, screenAllowed, screenPath } from './navState'

const dismissKey = (outletId: number) => `resto.checklist.dismissed.${outletId}`

/**
 * Opening an outlet: the setup checklist while the outlet is new (a supervisor or company admin, until it sells and
 * has its first settled bill, or the checklist is dismissed), otherwise straight to the role's main screen.
 */
export default function OutletHome() {
  const outletId = useOutletId()
  const me = useMe()
  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const company = me.data.companies.find((c) => c.outlets.some((o) => o.id === outletId))
  const outlet = company?.outlets.find((o) => o.id === outletId)
  if (!company || !outlet) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>
  const start = homeScreen(outlet)
  const main = screenAllowed(start, outlet) ? screenPath(start, company, outlet) : null
  if (outlet.role !== 'company_admin' && outlet.role !== 'supervisor') {
    return main ? <Navigate to={main} replace /> : <Alert role="status"><AlertDescription>Layar pelayan tidak dipakai di outlet ini: pesanan langsung dianggap sudah diantar. Tanyakan ke supervisor bila ada tugas lain untuk Anda.</AlertDescription></Alert>
  }
  return <SetupChecklist company={company} outlet={outlet} main={main!} />
}

function SetupChecklist({ company, outlet, main }: { company: MeCompany; outlet: MeOutlet; main: string }) {
  const data = useQuery<{ checklist: Checklist }>({ queryKey: [`/api/resto/outlets/${outlet.id}/checklist`], staleTime: 0 })
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(dismissKey(outlet.id)) === '1' } catch { return false } })
  if (data.isPending) return <Skeleton className="h-48 w-full" />
  if (data.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{data.error.message}</AlertDescription></Alert>
  const c = data.data.checklist
  if (dismissed || (c.menu && c.firstSale)) return <Navigate to={main} replace />
  const o = `/app/resto/o/${outlet.id}`
  const items: { done: boolean; label: string; hint: string; action: string; to: string }[] = [
    { done: c.menu, label: 'Menu', hint: 'Produk dengan harga yang dijual di outlet ini.', action: 'Tambah menu', to: screenPath('menu', company, outlet) },
    { done: c.tables, label: 'Meja', hint: 'Lewati bila hanya melayani bawa pulang.', action: 'Atur meja', to: `${o}/config` },
    { done: c.staff, label: 'Staf', hint: 'Kasir, pelayan, atau dapur yang memakai akun sendiri.', action: 'Tambah staf', to: company.admin ? `/app/resto/c/${company.id}/members` : `${o}/config` },
    { done: c.receipt, label: 'Teks struk', hint: 'Alamat, nomor telepon, atau ucapan terima kasih di struk.', action: 'Isi teks struk', to: `${o}/config` },
    { done: c.firstSale, label: 'Penjualan pertama', hint: 'Buka shift, catat pesanan, lalu bayar.', action: 'Buka kasir', to: `${o}/cashier` },
  ]
  const next = items.find((i) => !i.done)
  return <div className="mx-auto max-w-2xl space-y-4">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{outlet.name}</h1>
      <p className="text-sm text-muted-foreground">{company.name} · {outlet.code}</p>
    </div>
    {!outlet.active && <Alert role="status"><AlertDescription>Outlet ini nonaktif.</AlertDescription></Alert>}
    <Card>
      <CardHeader>
        <CardTitle>Siapkan outlet</CardTitle>
        <CardDescription>{items.filter((i) => i.done).length} dari {items.length} selesai. Daftar ini hilang setelah menu tersedia dan penjualan pertama lunas.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {items.map((item) => <li key={item.label} className="flex flex-wrap items-center gap-3 py-3">
            {item.done ? <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label="Selesai" /> : <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="Belum" />}
            <span className="min-w-0 flex-1"><span className={item.done ? 'block font-medium text-muted-foreground' : 'block font-medium'}>{item.label}</span><span className="block text-xs text-muted-foreground">{item.hint}</span></span>
            {!item.done && <Button asChild size="sm" variant={item === next ? 'default' : 'outline'}><Link to={item.to}>{item.action}</Link></Button>}
          </li>)}
        </ul>
      </CardContent>
    </Card>
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline"><Link to={main}>Langsung ke kasir</Link></Button>
      <Button variant="ghost" onClick={() => { try { localStorage.setItem(dismissKey(outlet.id), '1') } catch { /* private mode */ } setDismissed(true) }}>Sembunyikan daftar ini</Button>
    </div>
  </div>
}
