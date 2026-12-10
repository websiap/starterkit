/** @jsxImportSource react */
import { BarChart3, ChefHat, HandPlatter, History, Receipt, Settings2, UtensilsCrossed } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { ROLE_LABELS } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'

/** Landing page of one outlet: the screens the user's role there may open. */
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
  return <div className="space-y-4">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{outlet.name}</h1>
      <p className="text-sm text-muted-foreground">{company.name} · {outlet.code} · Anda masuk sebagai {ROLE_LABELS[outlet.role]}.</p>
    </div>
    {!outlet.active && <Alert role="status"><AlertDescription>Outlet ini nonaktif.</AlertDescription></Alert>}
    <div className="flex flex-wrap gap-2">
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor' || outlet.role === 'cashier') && <Button asChild><Link to={`/app/resto/o/${outlet.id}/cashier`}><Receipt />Kasir</Link></Button>}
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor' || outlet.role === 'kitchen') && <Button asChild variant={outlet.role === 'kitchen' ? 'default' : 'outline'}><Link to={`/app/resto/o/${outlet.id}/kitchen`}><ChefHat />Dapur</Link></Button>}
      {outlet.role !== 'kitchen' && outlet.flow.waiterScreen && <Button asChild variant={outlet.role === 'waiter' ? 'default' : 'outline'}><Link to={`/app/resto/o/${outlet.id}/waiter`}><HandPlatter />Siap diantar</Link></Button>}
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor') && <Button asChild variant="outline"><Link to={`/app/resto/o/${outlet.id}/config`}><Settings2 />Pengaturan outlet</Link></Button>}
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor') && <Button asChild variant="outline"><Link to={`/app/resto/o/${outlet.id}/menu`}><UtensilsCrossed />Menu outlet</Link></Button>}
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor') && <Button asChild variant="outline"><Link to={`/app/resto/o/${outlet.id}/report`}><BarChart3 />Laporan</Link></Button>}
      {(outlet.role === 'company_admin' || outlet.role === 'supervisor') && <Button asChild variant="outline"><Link to={`/app/resto/o/${outlet.id}/audit`}><History />Riwayat</Link></Button>}
      <Button asChild variant="outline"><Link to="/app/resto">Ganti outlet</Link></Button>
    </div>
  </div>
}
