/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Monitor } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import type { OutletScreen } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import CustomerDisplayPanel from './setup/CustomerDisplayPanel'
import { FlowOptionCard, flowSummary, useOutletFlow } from './setup/FlowPanel'
import ScreensPanel from './setup/ScreensPanel'
import StationsPanel from './setup/StationsPanel'

const SCREEN_TABS = ['devices', 'kitchen', 'waiter', 'customer'] as const
type ScreenTab = (typeof SCREEN_TABS)[number]
const ONLINE_MS = 3 * 60_000

function parseTab(raw: string | null): ScreenTab {
  if (raw === 'stations') return 'kitchen' // keep legacy ?tab=stations bookmarks working
  return SCREEN_TABS.includes(raw as ScreenTab) ? (raw as ScreenTab) : 'devices'
}

function KitchenSettingsTab({ outletId }: { outletId: number }) {
  return <div className="space-y-6">
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">Atur cara kerja layar dapur dan daftar stasiun produksi untuk outlet ini.</p>
      <FlowOptionCard outletId={outletId} option="twoStepKitchen" />
    </div>
    <StationsPanel outletId={outletId} />
  </div>
}

function WaiterSettingsTab({ outletId, onOpenDevices }: { outletId: number; onOpenDevices: () => void }) {
  const { flow } = useOutletFlow(outletId)
  const screens = useQuery<{ screens: OutletScreen[] }>({ queryKey: [`/api/resto/outlets/${outletId}/screens`] })
  const waiterScreens = screens.data?.screens.filter((s) => !s.revoked && s.kind === 'waiter') ?? []
  const now = Date.now()

  return <div className="max-w-xl space-y-5">
    <p className="text-sm text-muted-foreground">Atur apakah pesanan yang selesai dari dapur perlu ditandai diantar oleh pelayan.</p>
    <FlowOptionCard outletId={outletId} option="waiterScreen" />
    {flow && <p className="rounded-lg bg-muted p-3 text-sm">
      <span className="font-medium">Alur saat ini:</span> {flowSummary(flow)}
    </p>}

    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Perangkat layar pelayan</h2>
          <p className="text-xs text-muted-foreground">Tablet atau layar konter ambil yang terpasang sebagai layar pelayan.</p>
        </div>
        <Button size="sm" variant="outline" onClick={onOpenDevices}><Monitor />Pasangkan layar</Button>
      </div>
      {screens.isPending && <Skeleton className="h-12 w-full" />}
      {screens.data && !waiterScreens.length && <p className="text-sm text-muted-foreground">Belum ada perangkat layar pelayan terpasang. Anda tetap bisa memantau pesanan siap antar lewat tab <strong>Pantau pesanan → Siap diantar</strong>.</p>}
      {waiterScreens.length > 0 && <ul className="divide-y rounded-md border">
        {waiterScreens.map((sc) => {
          const live = sc.lastSeenAt !== null && now - Date.parse(sc.lastSeenAt) < ONLINE_MS
          return <li key={sc.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="font-medium">{sc.name}</span>
            <Badge variant={live ? 'default' : 'secondary'}>{live ? 'Online' : 'Offline'}</Badge>
          </li>
        })}
      </ul>}
    </div>
  </div>
}

/** Outlet screens: devices, kitchen display & stations, waiter display, and customer display appearance. */
export default function OutletScreens() {
  const outletId = useOutletId()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const tab = parseTab(params.get('tab'))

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

  return <div className="max-w-5xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Layar {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Pasangkan perangkat serta atur layar dapur, pelayan, dan pelanggan untuk outlet {outlet.code}.</p>
    </div>
    <Tabs value={tab} onValueChange={setTab} className="gap-5">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="devices">Perangkat</TabsTrigger>
        <TabsTrigger value="kitchen">Layar dapur</TabsTrigger>
        <TabsTrigger value="waiter">Layar pelayan</TabsTrigger>
        <TabsTrigger value="customer">Layar pelanggan</TabsTrigger>
      </TabsList>
      <TabsContent value="devices">
        <ScreensPanel outletId={outletId} waiterScreenEnabled={outlet.flow.waiterScreen} hideHeading />
      </TabsContent>
      <TabsContent value="kitchen">
        <KitchenSettingsTab outletId={outletId} />
      </TabsContent>
      <TabsContent value="waiter">
        <WaiterSettingsTab outletId={outletId} onOpenDevices={() => setTab('devices')} />
      </TabsContent>
      <TabsContent value="customer">
        <CustomerDisplayPanel outletId={outletId} outletName={outlet.name} />
      </TabsContent>
    </Tabs>
  </div>
}
