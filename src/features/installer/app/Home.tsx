/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowUpCircle, CircleAlert, ExternalLink, PackagePlus, Plus, SlidersHorizontal, UserRoundPlus } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DetailDrawer, DetailItem, DetailList, useViewParam } from '@/ui/DetailDrawer'
import { date, request, type Workspace } from '@/ui/shared'
import { compareVersions, type Installation, type MyInstallations, type Offer, type Probe, type UninstallResult } from '../contract'
import { activeToken, type Account } from '../deploy/connections'
import { syncCustomDomain } from '../deploy/domain'
import { AccountBar, AccountsStrip, accountStatus, TokenBadge } from './Accounts'
import { WorkerUsage } from './Usage'
import { AppIcon } from './AppIcon'
import { CopyButton, useConnections } from './Connect'
import { AdminTab, BackupTab, DomainTab, KitTab } from './Tabs'
import { UninstallSection, uninstallSummary } from './Uninstall'
import { UpgradeTab } from './Upgrade'

// `/app`: the member's apps as a launcher ("Aplikasi saya"). Each card has explicit actions (open, manage, or the
// pending setup/upgrade action) so badges never misdirect taps on phones; managing opens `?view=<id>&tab=`.
// `?akun=1` (the old token sheet) redirects to /app/akun.

const TABS = ['ringkasan', 'perbarui', 'pemakaian', 'domain', 'backup', 'kit', 'admin'] as const
type SheetTab = (typeof TABS)[number]

const probeKey = (installation: Installation) => [`/api/probe?host=${encodeURIComponent(installation.host)}&setup=1`]
export const addressOf = (installation: Installation) => installation.custom_domain ?? installation.host
/** Only a newer version is an upgrade: an admin offering an older one never downgrades an app. */
const upgradeOf = (installation: Installation, offer?: Offer) => offer && compareVersions(offer.version, installation.version) > 0 ? offer : null
const upgradePath = (installation: Installation) => `/app?view=${installation.id}&tab=perbarui`

/** Refreshes the custom domain from Cloudflare while the app's account has a token in this browser. */
function useDomainSync(installation: Installation) {
  useConnections()
  const queryClient = useQueryClient()
  const token = activeToken(installation.account_id)
  useQuery({
    queryKey: ['installer:custom-domain', installation.id, !!token], enabled: !!token, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async () => {
      const saved = await syncCustomDomain(token!, installation.account_id, installation.worker_name)
      if (saved && saved.custom_domain !== installation.custom_domain) void queryClient.invalidateQueries({ queryKey: ['/api/installations'] })
      return saved
    },
  })
}

function Tile({ installation, offer, onOpen }: { installation: Installation; offer?: Offer; onOpen: (tab?: SheetTab) => void }) {
  const probe = useQuery<Probe>({ queryKey: probeKey(installation) })
  useDomainSync(installation)
  const title = offer?.title ?? installation.usecase
  const address = addressOf(installation)
  const upgrade = upgradeOf(installation, offer)
  const needsSetup = probe.data?.setup === true
  const status = probe.isPending ? { dot: 'bg-muted-foreground/40 animate-pulse', text: `v${installation.version}`, label: 'Memeriksa…' }
    : probe.data?.version ? { dot: 'bg-emerald-500', text: `v${installation.version}`, label: `Berjalan, versi ${probe.data.version.version}` }
    : { dot: 'bg-destructive', text: 'Tidak bisa dihubungi', label: 'Tidak bisa dihubungi' }

  return <li className="flex flex-col rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
    <div className="flex items-start gap-3">
      <AppIcon icon={offer?.icon ?? ''} className="size-10" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground" title={address}>{address}</p>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground" title={status.label}>
            <span className={`size-2 shrink-0 rounded-full ${status.dot}`} />
            <span>{status.text}</span>
          </span>
          {needsSetup && <Badge variant="warning" className="h-5 px-1.5 text-[11px]">Perlu setup</Badge>}
          {upgrade && <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">v{upgrade.version} tersedia</Badge>}
        </div>
      </div>
    </div>

    <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
      {needsSetup ? <>
        <Button size="sm" className="min-h-10 flex-1" onClick={() => onOpen('admin')}><UserRoundPlus />Selesaikan setup</Button>
        <Button asChild size="sm" variant="outline" className="min-h-10">
          <a href={`https://${address}`} target="_blank" rel="noreferrer" aria-label={`Buka ${title}`}><ExternalLink />Buka</a>
        </Button>
        <Button size="sm" variant="ghost" className="min-h-10" onClick={() => onOpen()}><SlidersHorizontal />Kelola</Button>
      </> : upgrade ? <>
        <Button size="sm" className="min-h-10 flex-1" onClick={() => onOpen('perbarui')}><ArrowUpCircle />Perbarui</Button>
        <Button asChild size="sm" variant="outline" className="min-h-10">
          <a href={`https://${address}`} target="_blank" rel="noreferrer" aria-label={`Buka ${title}`}><ExternalLink />Buka</a>
        </Button>
        <Button size="sm" variant="ghost" className="min-h-10" onClick={() => onOpen()}><SlidersHorizontal />Kelola</Button>
      </> : <>
        <Button asChild size="sm" variant="secondary" className="min-h-10 flex-1">
          <a href={`https://${address}`} target="_blank" rel="noreferrer"><ExternalLink />Buka</a>
        </Button>
        <Button size="sm" variant="outline" className="min-h-10" onClick={() => onOpen()}><SlidersHorizontal />Kelola</Button>
      </>}
    </div>
  </li>
}

function InstallTile() {
  return <li><Link to="/app/pasang" className="flex h-full min-h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground">
    <Plus className="size-6" />Pasang aplikasi
  </Link></li>
}

function LoadingTiles() {
  return <div className="space-y-4">
    <Skeleton className="h-11 w-full rounded-lg" />
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, index) => <li key={index} className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
        <div className="flex gap-2 border-t pt-3">
          <Skeleton className="h-10 flex-1 rounded-md" />
          <Skeleton className="h-10 w-24 rounded-md" />
        </div>
      </li>)}
    </ul>
  </div>
}

function EmptyApps() {
  return <Card>
    <CardHeader>
      <CardTitle>Belum ada aplikasi terpasang</CardTitle>
      <CardDescription>Aplikasi yang Anda pasang lewat Websiap akan berjalan di akun Cloudflare Anda sendiri dan muncul di sini.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <ol className="grid gap-3 text-sm sm:grid-cols-3">
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">1. Hubungkan Cloudflare</p>
          <p className="mt-1 text-xs text-muted-foreground">Masuk dengan akun Cloudflare gratis Anda langsung dari browser.</p>
        </li>
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">2. Pilih aplikasi</p>
          <p className="mt-1 text-xs text-muted-foreground">Pilih aplikasi siap pakai dan tentukan alamat web-nya.</p>
        </li>
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">3. Buat admin &amp; pakai</p>
          <p className="mt-1 text-xs text-muted-foreground">Buka alamat aplikasi Anda dari HP atau laptop dan mulai gunakan.</p>
        </li>
      </ol>
      <Button asChild size="lg" className="w-full sm:w-auto"><Link to="/app/pasang"><PackagePlus />Pasang aplikasi pertama</Link></Button>
    </CardContent>
  </Card>
}

function Summary({ installation, offer, probe, onForget, onBusy, onUninstalled }: { installation: Installation; offer?: Offer; probe: Probe | undefined; onForget: () => void; onBusy: (busy: boolean) => void; onUninstalled: (result: UninstallResult) => void }) {
  const upgrade = upgradeOf(installation, offer)
  const address = addressOf(installation)
  return <div className="space-y-6">
    {upgrade && <Alert><ArrowUpCircle /><AlertDescription className="space-y-2">
      <p className="font-medium text-foreground">Versi {upgrade.version} tersedia.</p>
      {upgrade.notes && <p className="whitespace-pre-line">{upgrade.notes}</p>}
      <Button asChild size="sm"><Link replace to={upgradePath(installation)}><ArrowUpCircle />Perbarui ke {upgrade.version}</Link></Button>
    </AlertDescription></Alert>}
    <DetailList>
      <DetailItem label="Status">{!probe ? 'Memeriksa…' : probe.version ? `Berjalan, versi ${probe.version.version}` : <span className="text-destructive">Tidak bisa dihubungi</span>}</DetailItem>
      <DetailItem label="Versi tercatat">v{installation.version}</DetailItem>
      <DetailItem label="Alamat" wide>
        <div className="flex flex-wrap items-center gap-2">
          <a className="break-all underline" href={`https://${address}`} target="_blank" rel="noreferrer">{address}</a>
          <CopyButton text={`https://${address}`} label="Salin alamat" toastMessage="Alamat aplikasi disalin." size="xs" variant="ghost" />
        </div>
      </DetailItem>
      <DetailItem label="workers.dev"><span className="break-all">{installation.host}</span></DetailItem>
      <DetailItem label="Worker">{installation.worker_name}</DetailItem>
      <DetailItem label="Diperbarui">{date.format(new Date(installation.updated_at))}</DetailItem>
    </DetailList>
    <div className="flex flex-col items-start gap-3 border-t pt-4">
      <p className="text-sm font-medium text-destructive">Zona bahaya</p>
      <p className="text-sm text-muted-foreground"><strong>Hapus dari daftar</strong> hanya menghapus catatannya: aplikasi dan datanya tetap berjalan. <strong>Hapus aplikasi</strong> menghapus Worker dan seluruh datanya dari akun Cloudflare Anda.</p>
      <Button variant="outline" size="sm" onClick={onForget}>Hapus dari daftar</Button>
      <UninstallSection installation={installation} probe={probe} onBusy={onBusy} onDone={onUninstalled} />
    </div>
  </div>
}

/** Sticky horizontal tab strip with edge fade hints and auto-centering of the active tab on phones. */
function StickyTabsBar({ tab, showUpgrade, hasUpgrade, needsSetup }: { tab: SheetTab; showUpgrade: boolean; hasUpgrade: boolean; needsSetup: boolean }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [fade, setFade] = useState({ left: false, right: false })

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const update = () => setFade({
      left: element.scrollLeft > 4,
      right: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
    })
    update()
    element.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => { element.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [showUpgrade])

  useEffect(() => {
    const element = scroller.current
    const active = element?.querySelector<HTMLElement>('[data-state="active"]')
    if (!active) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    active.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' })
  }, [tab])

  return <div className="sticky -top-4 z-10 -mx-4 border-b bg-background/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/85">
    <div className="relative">
      <div ref={scroller} className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsList className="w-max min-w-full justify-start">
          <TabsTrigger value="ringkasan" className="flex-none">Ringkasan</TabsTrigger>
          {showUpgrade && <TabsTrigger value="perbarui" className="flex-none">Perbarui{hasUpgrade && <span className="ml-1 size-1.5 rounded-full bg-primary" />}</TabsTrigger>}
          <TabsTrigger value="pemakaian" className="flex-none">Pemakaian</TabsTrigger>
          <TabsTrigger value="domain" className="flex-none">Domain</TabsTrigger>
          <TabsTrigger value="backup" className="flex-none">Backup</TabsTrigger>
          <TabsTrigger value="kit" className="flex-none">Kit</TabsTrigger>
          <TabsTrigger value="admin" className="flex-none">Admin{needsSetup && <span className="ml-1 size-1.5 rounded-full bg-amber-500" />}</TabsTrigger>
        </TabsList>
      </div>
      {fade.left && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-background to-transparent" />}
      {fade.right && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent" />}
    </div>
  </div>
}

function AppSheet({ installation, offer, onClose, onForget, onUninstalled }: { installation: Installation | undefined; offer?: Offer; onClose: () => void; onForget: (installation: Installation) => void; onUninstalled: (installation: Installation, result: UninstallResult) => void }) {
  const [params, setParams] = useSearchParams()
  const probe = useQuery<Probe>({ queryKey: installation ? probeKey(installation) : ['installer:none'], enabled: !!installation })
  // An upgrade in progress keeps the sheet and its tab open (closing it would hide the progress, not stop it).
  const [busy, setBusy] = useState(false)
  const upgrade = installation ? upgradeOf(installation, offer) : null
  const tab = TABS.find(name => name === params.get('tab')) ?? 'ringkasan'
  // The Perbarui tab stays while open, so the result still shows once the new version is recorded.
  const showUpgrade = !!upgrade || tab === 'perbarui'
  const setTab = (next: string) => { if (!busy) setParams(current => { const copy = new URLSearchParams(current); copy.set('tab', next); return copy }, { replace: true }) }
  const title = installation ? offer?.title ?? installation.usecase : ''
  return <DetailDrawer open={!!installation} onOpenChange={open => { if (!open && !busy) onClose() }}
    title={installation && <span className="flex items-center gap-3"><AppIcon icon={offer?.icon ?? ''} className="size-8" />{title}</span>}
    status={installation && <Badge variant="secondary">v{installation.version}</Badge>}
    subtitle={installation && addressOf(installation)}
    actions={installation && <>
      <Button asChild size="sm"><a href={`https://${addressOf(installation)}`} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>
      {upgrade && tab !== 'perbarui' && <Button size="sm" variant="outline" onClick={() => setTab('perbarui')}><ArrowUpCircle />Perbarui ke {upgrade.version}</Button>}
    </>}>
    {installation && <div className="space-y-4">
      <AccountBar accountId={installation.account_id} accountName={installation.account_name} returnTo={`/app?view=${installation.id}&tab=${tab}`} />
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <StickyTabsBar tab={tab} showUpgrade={showUpgrade} hasUpgrade={!!upgrade} needsSetup={probe.data?.setup === true} />
        <TabsContent value="ringkasan"><Summary installation={installation} offer={offer} probe={probe.data} onForget={() => onForget(installation)} onBusy={setBusy} onUninstalled={result => onUninstalled(installation, result)} /></TabsContent>
        {showUpgrade && <TabsContent value="perbarui"><UpgradeTab installation={installation} probe={probe.data} onBusy={setBusy} /></TabsContent>}
        <TabsContent value="pemakaian"><WorkerUsage accountId={installation.account_id} workerName={installation.worker_name} returnTo={`/app?view=${installation.id}&tab=pemakaian`} /></TabsContent>
        <TabsContent value="domain"><DomainTab installation={installation} /></TabsContent>
        <TabsContent value="backup"><BackupTab installation={installation} probe={probe.data} /></TabsContent>
        <TabsContent value="kit"><KitTab installation={installation} /></TabsContent>
        <TabsContent value="admin"><AdminTab installation={installation} probe={probe.data} /></TabsContent>
      </Tabs>
    </div>}
  </DetailDrawer>
}

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const installations = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  const view = useViewParam('view')
  const [params, setParams] = useSearchParams()
  const [forgetting, setForgetting] = useState<Installation | null>(null)
  const list = installations.data?.installations
  const offers = installations.data?.offers ?? {}
  const viewed = list?.find(installation => String(installation.id) === view.id)
  const accounts: Account[] = (list ?? []).filter((entry, index, all) => all.findIndex(other => other.account_id === entry.account_id) === index)
    .map(entry => ({ id: entry.account_id, name: entry.account_name }))
  const connectionList = useConnections()
  // Group by Cloudflare account only once the apps run in more than one.
  const groups = accounts.length > 1 ? accounts.map(account => ({ account, apps: list!.filter(entry => entry.account_id === account.id) })) : [{ account: null, apps: list ?? [] }]

  const openSheet = (id: number, tab?: SheetTab) => setParams(current => {
    const copy = new URLSearchParams(current)
    copy.set('view', String(id))
    if (tab) copy.set('tab', tab)
    else copy.delete('tab')
    return copy
  })
  const closeSheet = () => setParams(current => { const copy = new URLSearchParams(current); copy.delete('view'); copy.delete('tab'); return copy })

  async function forget(installation: Installation) {
    try {
      await request(`/api/installations/${installation.id}`, 'DELETE')
      if (view.id === String(installation.id)) view.close()
      toast.success('Dihapus dari daftar.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus dari daftar.') }
  }

  if (params.get('akun') === '1') return <Navigate replace to="/app/akun" />
  return <div className="max-w-5xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Aplikasi saya</h1>
        <p className="text-muted-foreground">Halo, {user.username}. Aplikasi ini berjalan di akun Cloudflare Anda sendiri, bersama datanya.</p>
      </div>
      {(!list || list.length > 0) && <Button asChild><Link to="/app/pasang"><PackagePlus />Pasang aplikasi</Link></Button>}
    </header>

    {installations.error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{installations.error.message}</AlertDescription></Alert>
      : !list ? <LoadingTiles />
      : !list.length ? <EmptyApps />
      : <>
        <AccountsStrip accounts={accounts} />
        {groups.map(({ account, apps }) => <section key={account?.id ?? 'all'} className="space-y-3">
          {account && <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{account.name}</h2>
            <TokenBadge status={accountStatus(connectionList, account.id)} />
            {!accountStatus(connectionList, account.id).active && <Button asChild variant="outline" size="sm"><Link to="/app/akun">Hubungkan</Link></Button>}
          </div>}
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {apps.map(installation => <Tile key={installation.id} installation={installation} offer={offers[installation.usecase]} onOpen={tab => openSheet(installation.id, tab)} />)}
            {(!account || account.id === groups.at(-1)?.account?.id) && <InstallTile />}
          </ul>
        </section>)}
      </>}

    <AppSheet installation={viewed} offer={viewed ? offers[viewed.usecase] : undefined} onForget={setForgetting} onClose={closeSheet}
      onUninstalled={(installation, result) => {
        closeSheet()
        toast.success(`${addressOf(installation)} sudah dihapus.`, { description: uninstallSummary(installation, result) || undefined, duration: 20000, closeButton: true })
      }} />

    <AlertDialog open={forgetting !== null} onOpenChange={open => { if (!open) setForgetting(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus {forgetting && addressOf(forgetting)} dari daftar?</AlertDialogTitle>
          <AlertDialogDescription>Hanya catatannya yang dihapus. Aplikasi dan datanya tetap berjalan di akun Cloudflare Anda; untuk menghapusnya, pakai Hapus aplikasi. Memperbarui aplikasi lewat Websiap akan mencatatnya lagi.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (forgetting) void forget(forgetting) }}>Hapus dari daftar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
