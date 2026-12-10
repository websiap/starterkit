/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Separator } from '@/ui/components/separator'
import { Skeleton } from '@/ui/components/skeleton'
import { useMe, useOutletId } from './ActiveOutlet'
import FlowPanel from './setup/FlowPanel'
import KitchenStaffPanel from './setup/KitchenStaffPanel'
import ReceiptPanel from './setup/ReceiptPanel'
import StationsPanel from './setup/StationsPanel'
import TablesPanel from './setup/TablesPanel'

/** Outlet setup for supervisors and company admins: order flow, stations, tables, kitchen assignments, receipt identity. */
export default function OutletSetup() {
  const outletId = useOutletId()
  const me = useMe()
  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const outlet = me.data.companies.flatMap((c) => c.outlets).find((o) => o.id === outletId)
  const allowed = outlet && (outlet.role === 'company_admin' || outlet.role === 'supervisor')
  if (outletId === null || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>{outlet ? 'Hanya supervisor dan admin perusahaan yang dapat mengatur outlet.' : 'Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.'}</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>
  return <div className="space-y-8">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Pengaturan {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Alur pesanan, stasiun dapur, meja, penugasan staf dapur, dan teks struk untuk outlet {outlet.code}.</p>
    </div>
    <FlowPanel outletId={outletId} /><Separator />
    <StationsPanel outletId={outletId} /><Separator />
    <TablesPanel outletId={outletId} /><Separator />
    <KitchenStaffPanel outletId={outletId} /><Separator />
    <ReceiptPanel outletId={outletId} />
  </div>
}
