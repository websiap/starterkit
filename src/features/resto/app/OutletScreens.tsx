/** @jsxImportSource react */
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { useMe, useOutletId } from './ActiveOutlet'
import CustomerDisplayPanel from './setup/CustomerDisplayPanel'
import ScreensPanel from './setup/ScreensPanel'
import StationsPanel from './setup/StationsPanel'

const SCREEN_TABS = ['devices', 'stations', 'customer'] as const
type ScreenTab = (typeof SCREEN_TABS)[number]
const isScreenTab = (value: string | null): value is ScreenTab => SCREEN_TABS.includes(value as ScreenTab)

/** Outlet screens: pair and manage kitchen/customer displays, kitchen stations, and customer display appearance. */
export default function OutletScreens() {
  const outletId = useOutletId()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: ScreenTab = isScreenTab(raw) ? raw : 'devices'

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'devices') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const outlet = me.data.companies.flatMap((c) => c.outlets).find((o) => o.id === outletId)
  const allowed = outlet && (outlet.role === 'company_admin' || outlet.role === 'supervisor')
  if (outletId === null || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>{outlet ? 'Hanya supervisor dan admin perusahaan yang dapat mengelola layar.' : 'Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.'}</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Layar {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Pasangkan layar dapur dan layar pelanggan, atur stasiun dapur, serta tampilan layar pelanggan untuk outlet {outlet.code}.</p>
    </div>
    <Tabs value={tab} onValueChange={setTab} className="gap-6">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="devices">Perangkat layar</TabsTrigger>
        <TabsTrigger value="stations">Stasiun dapur</TabsTrigger>
        <TabsTrigger value="customer">Layar pelanggan</TabsTrigger>
      </TabsList>
      <TabsContent value="devices">
        <ScreensPanel outletId={outletId} />
      </TabsContent>
      <TabsContent value="stations">
        <StationsPanel outletId={outletId} />
      </TabsContent>
      <TabsContent value="customer">
        <CustomerDisplayPanel outletId={outletId} outletName={outlet.name} />
      </TabsContent>
    </Tabs>
  </div>
}
