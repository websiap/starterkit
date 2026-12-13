/** @jsxImportSource react */
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { useMe, useOutletId } from './ActiveOutlet'
import FlowPanel from './setup/FlowPanel'
import ReceiptPanel from './setup/ReceiptPanel'
import TablesPanel from './setup/TablesPanel'

const SETUP_TABS = ['flow', 'tables', 'receipt'] as const
type SetupTab = (typeof SETUP_TABS)[number]
const isSetupTab = (value: string | null): value is SetupTab => SETUP_TABS.includes(value as SetupTab)

/** Outlet setup for supervisors and company admins: order flow, tables, receipt identity. */
export default function OutletSetup() {
  const outletId = useOutletId()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: SetupTab = isSetupTab(raw) ? raw : 'flow'

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'flow') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const outlet = me.data.companies.flatMap((c) => c.outlets).find((o) => o.id === outletId)
  const allowed = outlet && (outlet.role === 'company_admin' || outlet.role === 'supervisor')
  if (outletId === null || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>{outlet ? 'Hanya supervisor dan admin perusahaan yang dapat mengatur outlet.' : 'Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.'}</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Pengaturan {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Alur pesanan, meja, dan teks struk untuk outlet {outlet.code}.</p>
    </div>
    <Tabs value={tab} onValueChange={setTab} className="gap-6">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="flow">Alur pesanan</TabsTrigger>
        <TabsTrigger value="tables">Meja</TabsTrigger>
        <TabsTrigger value="receipt">Struk</TabsTrigger>
      </TabsList>
      <TabsContent value="flow">
        <FlowPanel outletId={outletId} />
      </TabsContent>
      <TabsContent value="tables">
        <TablesPanel outletId={outletId} />
      </TabsContent>
      <TabsContent value="receipt">
        <ReceiptPanel outletId={outletId} />
      </TabsContent>
    </Tabs>
  </div>
}
