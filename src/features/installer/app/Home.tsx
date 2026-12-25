/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useBlocker, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, ArrowUpCircle, BarChart3, ChevronRight, CircleAlert, DatabaseBackup, ExternalLink, Globe, History, KeyRound, PackagePlus, SlidersHorizontal, UserRound } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { DetailDrawer, DetailItem, DetailList, useViewParam } from '@/ui/DetailDrawer'
import { date, request, type Workspace } from '@/ui/shared'
import { compareVersions, historyPath, installationStatus, type Installation, type MyInstallations, type Offer, type Probe, type UninstallResult } from '../contract'
import { activeToken, type Account } from '../deploy/connections'
import { syncCustomDomain } from '../deploy/domain'
import { AccountBar, AccountsStrip, accountStatus, TokenBadge } from './Accounts'
import { WorkerUsage } from './Usage'
import { AppIcon } from './AppIcon'
import { CopyButton, useConnections } from './Connect'
import { AdminTab, BackupTab, DomainTab, KitTab, sheetPath } from './Tabs'
import { UninstallSection, uninstallSummary } from './Uninstall'
import { UpgradeTab } from './Upgrade'

// `/app`: the member's apps as a launcher ("Aplikasi saya"). Each card has explicit actions (open, manage, or the
// pending setup/upgrade action) so badges never misdirect taps on phones; managing opens `?view=<id>&tab=`.
// `?akun=1` (the old token sheet) redirects to /app/akun.

const probeKey = (installation: Installation) => [`/api/probe?host=${encodeURIComponent(installation.host)}&setup=1`]
export const addressOf = (installation: Installation) => installation.custom_domain ?? installation.host
/** Only a newer version is an upgrade: an admin offering an older one never downgrades an app. */
const upgradeOf = (installation: Installation, offer?: Offer) => offer && compareVersions(offer.version, installation.version) > 0 ? offer : null

// Preserve the legacy tab keys in bookmarks and OAuth return URLs.
const TASKS = {
  perbarui: ['Pembaruan', ArrowUpCircle],
  pemakaian: ['Pemakaian & kuota', BarChart3],
  domain: ['Alamat & domain', Globe],
  admin: ['Akses admin', UserRound],
  backup: ['Cadangan data', DatabaseBackup],
  kit: ['Kit pemulihan', KeyRound],
} as const
type SheetTab = 'ringkasan' | keyof typeof TASKS
const isTask = (key: string | null): key is keyof typeof TASKS => !!key && Object.hasOwn(TASKS, key)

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

/** The version the app reports when it answers, else the one recorded at install. */
const activeVersion = (installation: Installation, probe?: Probe | null) => probe?.version?.version ?? installation.version

function AppStatus({ probe }: { probe: Probe | null | undefined }) {
  const variant = !probe ? 'outline' : probe.setup || !probe.version ? 'warning' : 'success'
  return <Badge variant={variant} className="max-w-full whitespace-normal">{installationStatus(probe)}</Badge>
}

function Tile({ installation, offer, onOpen }: { installation: Installation; offer?: Offer; onOpen: (tab?: SheetTab) => void }) {
  const probe = useQuery<Probe>({ queryKey: probeKey(installation) })
  useDomainSync(installation)
  const title = offer?.title ?? installation.usecase
  const address = addressOf(installation)
  const upgrade = upgradeOf(installation, offer)
  const needsSetup = probe.data?.setup === true
  return <li className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4">
    <div className="flex items-start gap-3">
      <AppIcon icon={offer?.icon ?? ''} />
      <div className="min-w-0 space-y-1">
        <h3 className="font-semibold wrap-anywhere">{title}</h3>
        <p className="text-sm wrap-anywhere text-muted-foreground">{address}</p>
        <div className="flex flex-wrap items-center gap-2">
          <AppStatus probe={probe.isError ? null : probe.data} />
          <span className="text-xs text-muted-foreground">v{activeVersion(installation, probe.data)}</span>
        </div>
      </div>
    </div>
    <div className="mt-auto space-y-2">
      {upgrade && <Button variant="link" className="h-auto min-h-9 px-0 text-left whitespace-normal text-ring" onClick={() => onOpen('perbarui')}>
        <ArrowUpCircle />Pembaruan tersedia<span className="sr-only"> untuk {title}</span>
      </Button>}
      <div className="flex items-stretch gap-2 border-t pt-3">
        {needsSetup
          ? <Button size="sm" className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal" onClick={() => onOpen('admin')}>Selesaikan pengaturan<span className="sr-only"> {title}</span></Button>
          : <Button asChild size="sm" className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal">
            <a href={`https://${address}`} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi<span className="sr-only"> {title}</span></a>
          </Button>}
        <Button size="sm" variant="outline" className="h-auto min-h-11" onClick={() => onOpen()}><SlidersHorizontal />Kelola<span className="sr-only"> {title}</span></Button>
      </div>
    </div>
  </li>
}

function LoadingTiles() {
  return <div className="space-y-4">
    <Skeleton className="h-11 w-full rounded-lg" />
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
      <CardDescription>Aplikasi yang Anda pasang lewat WebSIAP akan berjalan di akun Cloudflare Anda sendiri dan muncul di sini.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <ol className="grid gap-3 text-sm sm:grid-cols-3">
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">1. Pilih aplikasi</p>
          <p className="mt-1 text-xs text-muted-foreground">Lihat kegunaannya dan apa saja yang diperlukan.</p>
        </li>
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">2. Hubungkan Cloudflare</p>
          <p className="mt-1 text-xs text-muted-foreground">Belum punya akun? Buat dulu, gratis dengan email.</p>
        </li>
        <li className="rounded-lg border bg-muted/30 p-3">
          <p className="font-medium">3. Pasang dan mulai gunakan</p>
          <p className="mt-1 text-xs text-muted-foreground">Pilih nama alamatnya, lalu buat admin aplikasi.</p>
        </li>
      </ol>
      <Button asChild size="lg" className="w-full sm:w-auto"><Link to="/app/pasang"><PackagePlus />Jelajahi aplikasi</Link></Button>
    </CardContent>
  </Card>
}

function AppSheet({ installation, offer, history, onClose, onForget, onUninstalled }: { installation: Installation | undefined; offer?: Offer; /** Whether visitors can read what changed per version. */ history: boolean; onClose: () => void; onForget: (installation: Installation) => void; onUninstalled: (installation: Installation, result: UninstallResult) => void }) {
  const [params, setParams] = useSearchParams()
  const probe = useQuery<Probe>({ queryKey: installation ? probeKey(installation) : ['installer:none'], enabled: !!installation })
  const [busy, setBusy] = useState(false)
  useBlocker(busy && !!installation)
  useEffect(() => { if (!installation) setBusy(false) }, [installation])
  const requested = params.get('tab')
  const tab = isTask(requested) ? requested : 'ringkasan'
  const overview = tab === 'ringkasan'
  const upgrade = installation && upgradeOf(installation, offer)
  const address = installation && addressOf(installation)
  const title = offer?.title ?? installation?.usecase
  const tasks = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const previous = useRef<SheetTab>('ringkasan')

  // Only the active task mounts. In particular, listing the recovery kit must not read it.
  useEffect(() => {
    if (installation && previous.current !== tab) {
      if (overview) {
        const origin = tasks.current?.querySelector<HTMLButtonElement>(`[data-task="${previous.current}"]`)
          ?? tasks.current?.querySelector<HTMLButtonElement>('[data-task]')
        origin?.focus()
      } else back.current?.focus()
    }
    previous.current = installation ? tab : 'ringkasan'
  }, [installation?.id, tab, overview])

  function setTab(next: SheetTab) {
    if (busy) return
    const copy = new URLSearchParams(params)
    copy.set('tab', next)
    setParams(copy, { replace: true })
  }

  function task(name: keyof typeof TASKS, hint?: string) {
    const [label, Icon] = TASKS[name]
    return <Button variant="ghost" disabled={busy} data-task={name} onClick={() => setTab(name)} className="h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-3 text-left whitespace-normal focus-visible:ring-inset">
      <Icon className="text-muted-foreground" />
      <span className="min-w-0 flex-1">{label}{hint && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{hint}</span>}</span>
      <ChevronRight className="text-muted-foreground" />
    </Button>
  }

  return <DetailDrawer open={!!installation} onOpenChange={open => { if (!open && !busy) onClose() }}
    title={<span className="flex items-center gap-3"><AppIcon icon={offer?.icon ?? ''} className="size-8" /><span className="truncate">{title}</span></span>}
    status={overview && <AppStatus probe={probe.isError ? null : probe.data} />}
    subtitle={address && installation && <span className="wrap-anywhere">{address} · v{activeVersion(installation, probe.data)}</span>}
    actions={overview ? <>
      {probe.data?.setup
        ? <Button size="sm" className="min-h-10" disabled={busy} onClick={() => setTab('admin')}>Selesaikan pengaturan</Button>
        : <Button asChild size="sm" className="min-h-10"><a href={`https://${address}`} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi</a></Button>}
      <CopyButton text={`https://${address}`} label="Salin alamat" toastMessage="Alamat aplikasi disalin." size={probe.data?.setup ? 'icon' : 'sm'} className="min-h-10" />
    </> : <Button ref={back} variant="outline" size="sm" className="min-h-10" disabled={busy} onClick={() => setTab('ringkasan')}><ArrowLeft />Kembali ke ringkasan</Button>}>
    {installation && <div key={installation.id} className="space-y-4">
      {!overview && <h2 className="text-lg font-semibold">{TASKS[tab][0]}</h2>}
      {overview && <div ref={tasks} className="space-y-5">
        <div className="divide-y overflow-hidden rounded-lg border">
          {upgrade && task('perbarui', `Versi ${upgrade.version} tersedia`)}
          {task('pemakaian')}
          {task('domain')}
          {task('admin')}
          {history && <Button asChild variant="ghost" className="h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-3 focus-visible:ring-inset"><a href={historyPath(installation.usecase)} target="_blank" rel="noreferrer">
            <History className="text-muted-foreground" /><span className="min-w-0 flex-1">Riwayat perubahan</span><ExternalLink className="text-muted-foreground" />
          </a></Button>}
        </div>
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Cadangan &amp; pemulihan</h2>
          <div className="divide-y overflow-hidden rounded-lg border">
            {task('backup', 'Unduh salinan data aplikasi.')}
            {task('kit', 'Simpan kunci untuk pindah akun atau memasang ulang. Bukan cadangan data.')}
          </div>
        </section>
        {!busy && <AccountBar accountId={installation.account_id} accountName={installation.account_name} />}
        <details className="space-y-3 text-sm">
          <summary className="cursor-pointer py-2 font-medium">Informasi teknis</summary>
          <DetailList>
            <DetailItem label="Versi tercatat">v{installation.version}</DetailItem>
            {probe.data?.version && probe.data.version.version !== installation.version && <DetailItem label="Versi berjalan">v{probe.data.version.version}</DetailItem>}
            {address !== installation.host && <DetailItem label="workers.dev"><span className="break-all">{installation.host}</span></DetailItem>}
            <DetailItem label="Worker">{installation.worker_name}</DetailItem>
            <DetailItem label="Diperbarui">{date.format(new Date(installation.updated_at))}</DetailItem>
          </DetailList>
        </details>
        <details className="space-y-3 border-t pt-2 text-sm">
          <summary className="cursor-pointer py-2 font-medium text-destructive" onClick={event => { if (busy) event.preventDefault() }}>Penghapusan aplikasi</summary>
          <div className="space-y-2">
            <p className="text-muted-foreground">Hapus catatan di WebSIAP saja. Aplikasi dan datanya tetap ada di Cloudflare.</p>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onForget(installation)}>Hapus dari daftar</Button>
          </div>
          <div className="space-y-2 border-t pt-3">
            <p className="text-muted-foreground">Hapus aplikasi beserta database dan rahasianya dari Cloudflare. Tindakan ini tidak bisa dibatalkan.</p>
            <UninstallSection installation={installation} probe={probe.data} onBusy={setBusy} onDone={result => onUninstalled(installation, result)} />
          </div>
        </details>
      </div>}
      {tab === 'perbarui' && <UpgradeTab installation={installation} probe={probe.data} onBusy={setBusy} />}
      {tab === 'pemakaian' && <WorkerUsage accountId={installation.account_id} workerName={installation.worker_name} returnTo={sheetPath(installation, tab)} />}
      {tab === 'domain' && <DomainTab installation={installation} />}
      {tab === 'kit' && <KitTab installation={installation} />}
      {(tab === 'backup' || tab === 'admin') && (probe.isError ? <Alert variant="destructive"><CircleAlert /><AlertDescription>
        Status aplikasi belum bisa diperiksa. <Button variant="link" onClick={() => void probe.refetch()}>Coba lagi</Button>
      </AlertDescription></Alert> : tab === 'backup' ? <BackupTab installation={installation} probe={probe.data} /> : <AdminTab installation={installation} probe={probe.data} />)}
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

  const opener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!view.id && opener.current) {
      opener.current.focus({ preventScroll: true })
      opener.current = null
    }
  }, [view.id])
  const openSheet = (id: number, tab?: SheetTab) => {
    if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement
    const copy = new URLSearchParams(params)
    copy.set('view', String(id))
    if (tab) copy.set('tab', tab)
    else copy.delete('tab')
    setParams(copy)
  }
  const closeSheet = () => setParams(current => { const copy = new URLSearchParams(current); copy.delete('view'); copy.delete('tab'); return copy }, { replace: true })

  async function forget(installation: Installation) {
    try {
      await request(`/api/installations/${installation.id}`, 'DELETE')
      if (view.id === String(installation.id)) closeSheet()
      toast.success('Dihapus dari daftar.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus dari daftar.') }
  }

  if (params.get('akun') === '1') return <Navigate replace to="/app/akun" />
  return <div className="max-w-5xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Aplikasi saya</h1>
        <p className="text-muted-foreground">Halo, {user.username}.</p>
      </div>
      {!!list?.length && <Button asChild variant="outline"><Link to="/app/pasang"><PackagePlus />Jelajahi aplikasi</Link></Button>}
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
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {apps.map(installation => <Tile key={installation.id} installation={installation} offer={offers[installation.usecase]} onOpen={tab => openSheet(installation.id, tab)} />)}
          </ul>
        </section>)}
      </>}

    <AppSheet installation={viewed} offer={viewed ? offers[viewed.usecase] : undefined} history={!!viewed && !!installations.data?.histories.includes(viewed.usecase)} onForget={setForgetting} onClose={closeSheet}
      onUninstalled={(installation, result) => {
        closeSheet()
        toast.success(`${addressOf(installation)} sudah dihapus.`, { description: uninstallSummary(installation, result) || undefined, duration: 20000, closeButton: true })
      }} />

    <AlertDialog open={forgetting !== null} onOpenChange={open => { if (!open) setForgetting(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus {forgetting && addressOf(forgetting)} dari daftar?</AlertDialogTitle>
          <AlertDialogDescription>Hanya catatannya yang dihapus. Aplikasi dan datanya tetap berjalan di akun Cloudflare Anda; untuk menghapusnya, pakai Hapus aplikasi. Memperbarui aplikasi lewat WebSIAP akan mencatatnya lagi.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (forgetting) void forget(forgetting) }}>Hapus dari daftar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
