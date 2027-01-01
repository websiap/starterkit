/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ROLE_LABELS, type StaffAssignment } from '../contract'
import { useMe, useOutletId } from './ActiveOutlet'
import { MembersPanel } from './CompanyMembers'
import { OutletsPanel } from './CompanyOutlets'
import { ResponsiveTable } from './MobileCards'
import { FlowOptionCard, flowSummary, useOutletFlow } from './setup/FlowPanel'
import ChargesPanel from './setup/ChargesPanel'
import ReceiptPanel from './setup/ReceiptPanel'
import TablesPanel from './setup/TablesPanel'

const SETUP_TABS = ['tables', 'receipt', 'charges', 'staff', 'outlets'] as const
type SetupTab = (typeof SETUP_TABS)[number]

function parseTab(raw: string | null, admin: boolean): SetupTab {
  if (raw === 'outlets' && !admin) return 'tables'
  return SETUP_TABS.includes(raw as SetupTab) ? (raw as SetupTab) : 'tables'
}

function TablesAndAutoCloseTab({ outletId }: { outletId: number }) {
  const { flow } = useOutletFlow(outletId)
  return <div className="space-y-6">
    <div className="space-y-3">
      <FlowOptionCard outletId={outletId} option="autoClose" />
      {flow && <p className="max-w-xl rounded-lg bg-muted p-3 text-sm">
        <span className="font-medium">Alur saat ini:</span> {flowSummary(flow)}{' '}
        <Link to={`/app/resto/o/${outletId}/screens?tab=kitchen`} className="underline underline-offset-4 hover:text-foreground">Atur layar dapur &amp; pelayan</Link>
      </p>}
    </div>
    <TablesPanel outletId={outletId} />
  </div>
}

function OutletStaffReadOnly({ outletId }: { outletId: number }) {
  const staff = useQuery<{ staff: StaffAssignment[] }>({ queryKey: [`/api/resto/outlets/${outletId}/staff`] })
  return <section className="space-y-4">
    <p className="text-sm text-muted-foreground">Staf yang ditugaskan di outlet ini. Hubungi admin perusahaan untuk menambah atau mengubah peran staf.</p>
    {staff.isPending && <Skeleton className="h-32 w-full" />}
    {staff.isError && <Alert variant="destructive" role="alert"><AlertDescription>{staff.error.message}</AlertDescription></Alert>}
    {staff.data && <ResponsiveTable
      rows={staff.data.staff}
      rowKey={(m) => m.userId}
      empty="Belum ada staf terdaftar di outlet ini."
      cardTitle={(m) => <div className="font-medium">{m.displayName || m.username}</div>}
      cardSubtitle={(m) => m.displayName ? <div className="text-xs text-muted-foreground">{m.username}</div> : null}
      cardFields={[
        { id: 'role', label: 'Peran', cell: (m) => ROLE_LABELS[m.role] },
        { id: 'status', label: 'Status', cell: (m) => <Badge variant={m.active ? 'outline' : 'destructive'}>{m.active ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
      columns={[
        {
          id: 'staff', header: 'Staf', cellClassName: 'font-medium',
          cell: (m) => <><div>{m.displayName || m.username}</div>{m.displayName && <div className="text-xs font-normal text-muted-foreground">{m.username}</div>}</>,
        },
        { id: 'role', header: 'Peran', cell: (m) => ROLE_LABELS[m.role] },
        { id: 'status', header: 'Status', cell: (m) => <Badge variant={m.active ? 'outline' : 'destructive'}>{m.active ? 'Aktif' : 'Nonaktif'}</Badge> },
      ]}
    />}
  </section>
}

/** Outlet & company settings: tables & auto-close, receipt identity, staff & access, and branches. */
export default function OutletSetup() {
  const outletId = useOutletId()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const company = me.data?.companies.find((c) => c.outlets.some((o) => o.id === outletId))
  const outlet = company?.outlets.find((o) => o.id === outletId)
  const admin = !!company?.admin
  const tab = parseTab(params.get('tab'), admin)

  function setTab(next: string) {
    const updated = new URLSearchParams(params)
    if (next === 'tables') updated.delete('tab')
    else updated.set('tab', next)
    setParams(updated, { replace: true })
  }

  if (me.isPending) return <Skeleton className="h-24 w-full" />
  if (me.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{me.error.message}</AlertDescription></Alert>
  const allowed = outlet && (outlet.role === 'company_admin' || outlet.role === 'supervisor')
  if (outletId === null || !company || !outlet || !allowed) return <div className="space-y-4">
    <Alert variant="destructive" role="alert"><AlertDescription>{outlet ? 'Hanya supervisor dan admin perusahaan yang dapat mengatur outlet.' : 'Outlet ini tidak tersedia untuk akun Anda. Pilih outlet lain.'}</AlertDescription></Alert>
    <Button asChild variant="outline"><Link to="/app/resto">Pilih outlet</Link></Button>
  </div>

  return <div className="max-w-5xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Pengaturan {outlet.name}</h1>
      <p className="text-sm text-muted-foreground">Meja, teks struk, pajak dan diskon, dan akses staf untuk outlet {outlet.code}.</p>
    </div>
    <Tabs value={tab} onValueChange={setTab} className="gap-5">
      <TabsList className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="tables">Meja</TabsTrigger>
        <TabsTrigger value="receipt">Struk</TabsTrigger>
        <TabsTrigger value="charges">Biaya &amp; diskon</TabsTrigger>
        <TabsTrigger value="staff">Staf</TabsTrigger>
        {admin && <TabsTrigger value="outlets">Outlet</TabsTrigger>}
      </TabsList>
      <TabsContent value="tables">
        <TablesAndAutoCloseTab outletId={outletId} />
      </TabsContent>
      <TabsContent value="receipt">
        <ReceiptPanel outletId={outletId} hideHeading />
      </TabsContent>
      <TabsContent value="charges">
        <ChargesPanel outletId={outletId} />
      </TabsContent>
      <TabsContent value="staff">
        {admin ? <MembersPanel companyId={company.id} hideHeading /> : <OutletStaffReadOnly outletId={outletId} />}
      </TabsContent>
      {admin && <TabsContent value="outlets">
        <OutletsPanel companyId={company.id} activeOutletId={outletId} hideHeading />
      </TabsContent>}
    </Tabs>
  </div>
}
