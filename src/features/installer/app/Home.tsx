/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowUpCircle, CircleAlert, ExternalLink, Globe, KeyRound, Loader2, PackagePlus, Trash2, UserRoundPlus } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { date, request, type Workspace } from '@/ui/shared'
import { compareVersions, type Installation, type MyInstallations, type Offer, type Probe } from '../contract'
import { AppIcon } from './AppIcon'

// `/app`: the member's apps ("Aplikasi saya"), as recorded after each install or upgrade.

function AppCard({ installation, offer, onForget }: { installation: Installation; offer?: Offer; onForget: () => void }) {
  const probe = useQuery<Probe>({ queryKey: [`/api/probe?host=${encodeURIComponent(installation.host)}&setup=1`] })
  // Only a newer version is an upgrade: an admin offering an older one never downgrades an app.
  const upgrade = offer && compareVersions(offer.version, installation.version) > 0 ? offer : null
  const kitPath = `/app/kit?account=${installation.account_id}&worker=${encodeURIComponent(installation.worker_name)}`
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-3">
        <AppIcon icon={offer?.icon ?? ''} className="size-9" />
        <span className="flex-1">{offer?.title ?? installation.usecase}</span>
        <Badge variant="secondary">v{installation.version}</Badge>
      </CardTitle>
      <CardDescription>
        <a className="underline" href={`https://${installation.host}`} target="_blank" rel="noreferrer">{installation.host}</a>
        <span className="block text-xs">Akun Cloudflare {installation.account_name} · diperbarui {date.format(new Date(installation.updated_at))}</span>
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-2">
      {probe.isPending ? <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa…</span>
        : probe.data?.version ? <span className="text-xs text-muted-foreground">Berjalan, versi {probe.data.version.version}</span>
        : <span className="flex items-center gap-1 text-xs text-destructive"><CircleAlert className="size-3" />Tidak bisa dihubungi</span>}
      {upgrade && <Alert><ArrowUpCircle /><AlertDescription>
        <p>Versi {upgrade.version} tersedia.</p>
        {upgrade.notes && <p className="whitespace-pre-line">{upgrade.notes}</p>}
      </AlertDescription></Alert>}
    </CardContent>
    <CardFooter className="flex flex-wrap gap-2">
      <Button asChild size="sm"><a href={`https://${installation.host}`} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>
      {upgrade && <Button asChild size="sm" variant="outline">
        <Link to={`/app/pasang?app=${encodeURIComponent(installation.usecase)}&worker=${encodeURIComponent(installation.worker_name)}`}><ArrowUpCircle />Perbarui ke {upgrade.version}</Link>
      </Button>}
      <Button asChild size="sm" variant="ghost">
        <Link to={`/app/domain?account=${installation.account_id}&worker=${encodeURIComponent(installation.worker_name)}`}><Globe />Domain</Link>
      </Button>
      {probe.isSuccess && !probe.isFetching && probe.data.setup === true && <Button asChild size="sm" variant="ghost">
        <Link to={`${kitPath}&mode=setup`}><UserRoundPlus />Buka setup</Link>
      </Button>}
      <Button asChild size="sm" variant="ghost">
        <Link to={kitPath}><KeyRound />Kit pemulihan</Link>
      </Button>
      <Button size="sm" variant="ghost" onClick={onForget}><Trash2 />Hapus dari daftar</Button>
    </CardFooter>
  </Card>
}

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const installations = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  const [forgetting, setForgetting] = useState<Installation | null>(null)
  const list = installations.data?.installations

  async function forget(installation: Installation) {
    try { await request(`/api/installations/${installation.id}`, 'DELETE'); toast.success('Dihapus dari daftar.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus dari daftar.') }
  }

  return <div className="max-w-4xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Aplikasi saya</h1>
        <p className="text-muted-foreground">Halo, {user.username}. Aplikasi ini berjalan di akun Cloudflare Anda sendiri, bersama datanya.</p>
      </div>
      <Button asChild><Link to="/app/pasang"><PackagePlus />Pasang aplikasi</Link></Button>
    </header>

    {installations.error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{installations.error.message}</AlertDescription></Alert>
      : !list ? <Loader2 className="animate-spin" />
      : !list.length ? <Card><CardHeader>
          <CardTitle>Belum ada aplikasi</CardTitle>
          <CardDescription>Aplikasi yang Anda pasang atau perbarui lewat installer akan muncul di sini.</CardDescription>
        </CardHeader></Card>
      : <div className="grid gap-4 sm:grid-cols-2">{list.map(installation =>
          <AppCard key={installation.id} installation={installation} offer={installations.data?.offers[installation.usecase]} onForget={() => setForgetting(installation)} />)}
        </div>}

    <AlertDialog open={forgetting !== null} onOpenChange={open => { if (!open) setForgetting(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus {forgetting?.host} dari daftar?</AlertDialogTitle>
          <AlertDialogDescription>Hanya catatannya yang dihapus. Aplikasi dan datanya tetap berjalan di akun Cloudflare Anda; untuk menghapusnya, buka dasbor Cloudflare. Memperbarui aplikasi lewat installer akan mencatatnya lagi.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (forgetting) void forget(forgetting) }}>Hapus dari daftar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
