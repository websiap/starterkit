/** @jsxImportSource react */
import { useState } from 'react'
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowUpCircle, CircleAlert, ExternalLink, Info, Loader2, PackagePlus, Plus } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DetailDrawer, DetailItem, DetailList, useViewParam } from '@/ui/DetailDrawer'
import { date, request, type Workspace } from '@/ui/shared'
import { compareVersions, type Installation, type MyInstallations, type Offer, type Probe, type UninstallResult } from '../contract'
import { activeToken, type Account } from '../deploy/connections'
import { syncCustomDomain } from '../deploy/domain'
import { AccountBar, AccountsStrip, accountStatus, TokenBadge } from './Accounts'
import { WorkerUsage } from './Usage'
import { AppIcon } from './AppIcon'
import { useConnections } from './Connect'
import { AdminTab, BackupTab, DomainTab, KitTab } from './Tabs'
import { UninstallSection, uninstallSummary } from './Uninstall'
import { UpgradeTab } from './Upgrade'

// `/app`: the member's apps as a launcher ("Aplikasi saya"). A tile opens its app; ⓘ opens the app's sheet
// (`?view=<id>&tab=`) with its details and the actions that need a Cloudflare token. `?akun=1` (the old token sheet) goes to /app/akun.

const TABS = ['ringkasan', 'perbarui', 'pemakaian', 'domain', 'backup', 'kit', 'admin'] as const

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

function Tile({ installation, offer, onDetails }: { installation: Installation; offer?: Offer; onDetails: () => void }) {
  const probe = useQuery<Probe>({ queryKey: probeKey(installation) })
  useDomainSync(installation)
  const title = offer?.title ?? installation.usecase
  const address = addressOf(installation)
  const status = probe.isPending ? { dot: 'bg-muted-foreground/40 animate-pulse', label: 'Memeriksa…' }
    : probe.data?.version ? { dot: 'bg-emerald-500', label: `Berjalan, versi ${probe.data.version.version}` }
    : { dot: 'bg-destructive', label: 'Tidak bisa dihubungi' }
  return <li className="group relative rounded-xl border bg-card transition hover:border-primary/50 hover:shadow-sm focus-within:ring-2 focus-within:ring-ring/50">
    <a href={`https://${address}`} target="_blank" rel="noreferrer" className="flex h-full flex-col gap-3 rounded-xl p-4 outline-none" aria-label={`Buka ${title} (${address})`}>
      <AppIcon icon={offer?.icon ?? ''} className="size-10" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{address}</span>
      </span>
      <span className="mt-auto flex flex-wrap items-center gap-1.5 text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground" title={status.label}><span className={`size-2 rounded-full ${status.dot}`} /><span>{probe.data?.version || probe.isPending ? `v${installation.version}` : status.label}</span></span>
        {upgradeOf(installation, offer) && <Badge className="h-5 px-1.5 text-[11px]"><ArrowUpCircle />Update</Badge>}
        {probe.data?.setup === true && <Badge variant="outline" className="h-5 px-1.5 text-[11px] text-amber-700 dark:text-amber-400">Perlu setup</Badge>}
      </span>
    </a>
    <Button variant="ghost" size="icon" className="absolute top-2 right-2 size-8" aria-label={`Detail ${title}`} onClick={onDetails}><Info /></Button>
  </li>
}

function InstallTile() {
  return <li><Link to="/app/pasang" className="flex h-full min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground transition hover:border-primary hover:text-foreground">
    <Plus className="size-6" />Pasang aplikasi
  </Link></li>
}

function Summary({ installation, offer, probe, onForget, onBusy, onUninstalled }: { installation: Installation; offer?: Offer; probe: Probe | undefined; onForget: () => void; onBusy: (busy: boolean) => void; onUninstalled: (result: UninstallResult) => void }) {
  const upgrade = upgradeOf(installation, offer)
  return <div className="space-y-6">
    {upgrade && <Alert><ArrowUpCircle /><AlertDescription className="space-y-2">
      <p className="font-medium text-foreground">Versi {upgrade.version} tersedia.</p>
      {upgrade.notes && <p className="whitespace-pre-line">{upgrade.notes}</p>}
      <Button asChild size="sm"><Link replace to={upgradePath(installation)}><ArrowUpCircle />Perbarui ke {upgrade.version}</Link></Button>
    </AlertDescription></Alert>}
    <DetailList>
      <DetailItem label="Status">{!probe ? 'Memeriksa…' : probe.version ? `Berjalan, versi ${probe.version.version}` : <span className="text-destructive">Tidak bisa dihubungi</span>}</DetailItem>
      <DetailItem label="Versi tercatat">v{installation.version}</DetailItem>
      <DetailItem label="Alamat"><a className="break-all underline" href={`https://${addressOf(installation)}`} target="_blank" rel="noreferrer">{addressOf(installation)}</a></DetailItem>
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
      <TabsList className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="ringkasan" className="flex-none">Ringkasan</TabsTrigger>
        {showUpgrade && <TabsTrigger value="perbarui" className="flex-none">Perbarui{upgrade && <span className="ml-1 size-1.5 rounded-full bg-primary" />}</TabsTrigger>}
        <TabsTrigger value="pemakaian" className="flex-none">Pemakaian</TabsTrigger>
        <TabsTrigger value="domain" className="flex-none">Domain</TabsTrigger>
        <TabsTrigger value="backup" className="flex-none">Backup</TabsTrigger>
        <TabsTrigger value="kit" className="flex-none">Kit</TabsTrigger>
        <TabsTrigger value="admin" className="flex-none">Admin{probe.data?.setup === true && <span className="ml-1 size-1.5 rounded-full bg-amber-500" />}</TabsTrigger>
      </TabsList>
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
      <Button asChild><Link to="/app/pasang"><PackagePlus />Pasang aplikasi</Link></Button>
    </header>

    {installations.error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{installations.error.message}</AlertDescription></Alert>
      : !list ? <Loader2 className="animate-spin" />
      : <>
        <AccountsStrip accounts={accounts} />
        {!list.length && <p className="text-sm text-muted-foreground">Belum ada aplikasi. Aplikasi yang Anda pasang atau perbarui lewat Websiap akan muncul di sini.</p>}
        {groups.map(({ account, apps }) => <section key={account?.id ?? 'all'} className="space-y-3">
          {account && <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{account.name}</h2>
            <TokenBadge status={accountStatus(connectionList, account.id)} />
            {!accountStatus(connectionList, account.id).active && <Button asChild variant="link" size="sm" className="h-auto p-0"><Link to="/app/akun">Hubungkan</Link></Button>}
          </div>}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3">
            {apps.map(installation => <Tile key={installation.id} installation={installation} offer={offers[installation.usecase]} onDetails={() => view.open(installation.id)} />)}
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
