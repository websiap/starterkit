/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowUpCircle, CircleAlert, ExternalLink, KeyRound, Loader2, PackagePlus, Trash2 } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { date, request, type Workspace } from '@/ui/shared'
import { compareVersions, type Catalog, type Installation, type Probe, type Release } from '../contract'

// `/app`: the member's apps ("Aplikasi saya"), as recorded after each install or upgrade.

function Status({ host }: { host: string }) {
  const { data, isPending } = useQuery<Probe>({ queryKey: [`/api/probe?host=${encodeURIComponent(host)}`], staleTime: 60_000 })
  if (isPending) return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa…</span>
  if (data?.version) return <span className="text-xs text-muted-foreground">Berjalan, versi {data.version.version}</span>
  return <span className="flex items-center gap-1 text-xs text-destructive"><CircleAlert className="size-3" />Tidak bisa dihubungi</span>
}

function AppCard({ installation, release, onForget }: { installation: Installation; release?: Release; onForget: () => void }) {
  const upgrade = release && compareVersions(release.version, installation.version) > 0 ? release : null
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center justify-between gap-2">
        <span>{release?.title ?? installation.usecase}</span>
        <Badge variant="secondary">v{installation.version}</Badge>
      </CardTitle>
      <CardDescription>
        <a className="underline" href={`https://${installation.host}`} target="_blank" rel="noreferrer">{installation.host}</a>
        <span className="block text-xs">Akun Cloudflare {installation.account_name} · diperbarui {date.format(new Date(installation.updated_at))}</span>
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-2">
      <Status host={installation.host} />
      {upgrade && <Alert><ArrowUpCircle /><AlertDescription>Versi {upgrade.version} tersedia.</AlertDescription></Alert>}
    </CardContent>
    <CardFooter className="flex flex-wrap gap-2">
      <Button asChild size="sm"><a href={`https://${installation.host}`} target="_blank" rel="noreferrer"><ExternalLink />Buka</a></Button>
      {upgrade && <Button asChild size="sm" variant="outline">
        <Link to={`/app/pasang?app=${encodeURIComponent(installation.usecase)}&worker=${encodeURIComponent(installation.worker_name)}`}><ArrowUpCircle />Perbarui ke {upgrade.version}</Link>
      </Button>}
      <Button asChild size="sm" variant="ghost">
        <Link to={`/app/kit?account=${installation.account_id}&worker=${encodeURIComponent(installation.worker_name)}`}><KeyRound />Kit pemulihan</Link>
      </Button>
      <Button size="sm" variant="ghost" onClick={onForget}><Trash2 />Hapus dari daftar</Button>
    </CardFooter>
  </Card>
}

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const installations = useQuery<{ installations: Installation[] }>({ queryKey: ['/api/installations'] })
  const catalog = useQuery<Catalog>({ queryKey: ['/api/releases'] })
  const [forgetting, setForgetting] = useState<Installation | null>(null)
  const releases = new Map((catalog.data?.releases ?? []).map(release => [release.usecase, release]))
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
          <AppCard key={installation.id} installation={installation} release={releases.get(installation.usecase)} onForget={() => setForgetting(installation)} />)}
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
