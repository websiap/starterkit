/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import type { Checklist, MeCompany, MeOutlet } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import ChecklistSheet, { type ChecklistStep } from './ChecklistSheet'
import { OutletDay } from './Dashboard'

const dismissKey = (outletId: number) => `resto.checklist.dismissed.${outletId}`

/**
 * An outlet's Beranda (`/app/resto/o/:id`, where Beranda in the sidebar and `/app` lead): the setup checklist while the
 * outlet is new (for a supervisor or company admin, until it sells and has its first settled bill, or it is hidden),
 * otherwise the day at the outlet.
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
  return <Home company={company} outlet={outlet} />
}

function Home({ company, outlet }: { company: MeCompany; outlet: MeOutlet }) {
  const managing = outlet.role === 'company_admin' || outlet.role === 'supervisor'
  const data = useQuery<{ checklist: Checklist }>({ queryKey: [`/api/resto/outlets/${outlet.id}/checklist`], staleTime: 0, enabled: managing })
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(dismissKey(outlet.id)) === '1' } catch { return false } })
  const remember = (value: boolean) => { try { if (value) localStorage.setItem(dismissKey(outlet.id), '1'); else localStorage.removeItem(dismissKey(outlet.id)) } catch { /* private mode */ } setDismissed(value) }
  const c = data.data?.checklist
  if (managing && data.isPending) return <Skeleton className="h-48 w-full" />
  if (c && !dismissed && !(c.menu && c.firstSale)) return <SetupChecklist company={company} outlet={outlet} checklist={c} onDismiss={() => remember(true)} />
  return <OutletDay company={company} outlet={outlet} onSetup={() => remember(false)} />
}

function SetupChecklist({ company, outlet, checklist: c, onDismiss }: { company: MeCompany; outlet: MeOutlet; checklist: Checklist; onDismiss: () => void }) {
  const o = `/app/resto/o/${outlet.id}`
  const [sheet, setSheet] = useState<ChecklistStep | null>(null)
  const items: { done: boolean; label: string; hint: string; action: string; sheet?: ChecklistStep; to?: string }[] = [
    { done: c.menu, label: 'Menu', hint: 'Produk dengan harga yang dijual di outlet ini.', action: 'Tambah menu', sheet: 'menu' },
    { done: c.tables, label: 'Meja', hint: 'Lewati bila hanya melayani bawa pulang.', action: 'Atur meja', sheet: 'tables' },
    { done: c.staff, label: 'Staf', hint: 'Kasir, pelayan, atau supervisor yang memakai akun sendiri.', action: 'Tambah staf', sheet: 'staff' },
    { done: c.receipt, label: 'Teks struk', hint: 'Alamat, nomor telepon, atau ucapan terima kasih di struk.', action: 'Isi teks struk', sheet: 'receipt' },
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
            {!item.done && (item.sheet
              ? <Button size="sm" variant={item === next ? 'default' : 'outline'} onClick={() => setSheet(item.sheet!)}>{item.action}</Button>
              : <Button asChild size="sm" variant={item === next ? 'default' : 'outline'}><Link to={item.to!}>{item.action}</Link></Button>)}
          </li>)}
        </ul>
      </CardContent>
    </Card>
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" onClick={onDismiss}>Sembunyikan daftar ini</Button>
    </div>
    <ChecklistSheet step={sheet} company={company} outlet={outlet} onClose={() => setSheet(null)} />
  </div>
}
