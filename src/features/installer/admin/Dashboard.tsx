/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpCircle, Boxes, ExternalLink, Rocket, Settings, ShieldCheck, Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { StatCard } from '@/ui/StatCard'
import { usePublicSettings } from '@/ui/site'
import type { Workspace } from '@/ui/shared'
import { compareVersions, type AdminApp, type AdminInstallation, type InstallationsSummary, type InstallerConfig } from '../contract'

// `/admin`: operational overview for the installer's operator (releases, installations, and setup checklist).

const offeredOf = (app: AdminApp) => app.settings?.follow_latest ? app.latestCompleteVersion : app.settings?.offered_version ?? null

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const publicSettings = usePublicSettings()
  const releases = useQuery<{ apps: AdminApp[] }>({ queryKey: ['/api/admin/releases'] })
  const installations = useQuery<{ installations: AdminInstallation[]; summary: InstallationsSummary }>({ queryKey: ['/api/admin/installations'] })
  const config = useQuery<InstallerConfig>({ queryKey: ['/api/installer/config'], staleTime: Infinity })

  const apps = releases.data?.apps ?? []
  const visibleApps = apps.filter(app => app.settings?.visible).length
  const hiddenApps = apps.length - visibleApps
  const behindReleases = apps.filter(app => {
    if (app.settings?.follow_latest) return false
    const offered = offeredOf(app)
    return !!offered && offered !== app.versions[0]
  }).length

  const offeredByUsecase = new Map(apps.map(app => [app.usecase, offeredOf(app)]))
  const totalInstallations = (installations.data?.summary ?? []).reduce((sum, row) => sum + row.count, 0)
  const activeUsecases = new Set((installations.data?.summary ?? []).map(row => row.usecase)).size
  const outdatedInstallations = (installations.data?.installations ?? []).filter(row => {
    const offered = offeredByUsecase.get(row.usecase)
    return !!offered && compareVersions(offered, row.version) > 0
  }).length

  const signupOpen = publicSettings['auth.publicSignup'] === true
  const oauthReady = Boolean(config.data?.oauthClientId)
  const loadingStats = releases.isPending || installations.isPending

  return <div className="max-w-5xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Halo, {user.username}.</h1>
      <p className="text-muted-foreground">Ringkasan rilis, pemasangan pengguna, dan kesiapan installer.</p>
    </header>

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Aplikasi tampil" value={visibleApps} hint={!apps.length ? 'Belum ada rilis' : hiddenApps ? `${hiddenApps} belum tampil` : 'Semua tampil'} icon={Rocket} loading={releases.isPending} />
      <StatCard label="Total pemasangan" value={totalInstallations} hint={activeUsecases ? `di ${activeUsecases} aplikasi` : 'Belum ada'} icon={Boxes} loading={installations.isPending} />
      <StatCard label="Versi baru di bucket" value={behindReleases} hint={!apps.length ? 'Belum ada rilis' : behindReleases ? 'Rilis manual tertinggal' : 'Semua mutakhir'} icon={ArrowUpCircle} loading={releases.isPending} />
      <StatCard label="Pemasangan versi lama" value={outdatedInstallations} hint={!totalInstallations ? 'Belum ada' : outdatedInstallations ? 'Bisa diperbarui pengguna' : 'Semua versi terbaru'} icon={ShieldCheck} loading={loadingStats} />
    </div>

    <Card>
      <CardHeader>
        <CardTitle>Checklist konfigurasi</CardTitle>
        <CardDescription>Pastikan pengaturan dasar ini sesuai sebelum membagikan situs ke pengguna.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">Pendaftaran publik</p>
              <Badge variant={signupOpen ? 'success' : 'warning'}>{signupOpen ? 'Aktif' : 'Ditutup'}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">{signupOpen ? 'Pengunjung bisa mendaftar akun member sendiri dari halaman depan.' : 'Hanya admin yang bisa membuat akun. Aktifkan di Pengaturan bila ingin pendaftaran mandiri.'}</p>
          </div>
          <Button asChild size="sm" variant="outline"><Link to="/admin/settings"><Settings />Pengaturan</Link></Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">Login Cloudflare (OAuth)</p>
              {config.isPending
                ? <Badge variant="outline">Memeriksa…</Badge>
                : <Badge variant={oauthReady ? 'success' : 'secondary'}>{oauthReady ? 'Aktif' : 'API token saja'}</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">{oauthReady ? 'Pengguna bisa menghubungkan akun Cloudflare dalam 1 klik.' : 'Setel CLOUDFLARE_OAUTH_CLIENT_ID bila ingin menyediakan tombol Login Cloudflare 1 klik.'}</p>
          </div>
        </div>
      </CardContent>
    </Card>

    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">Aksi cepat</h2>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><Link to="/admin/rilis"><Rocket />Kelola rilis</Link></Button>
        <Button asChild variant="outline"><Link to="/admin/pemasangan"><Boxes />Lihat pemasangan</Link></Button>
        <Button asChild variant="outline"><Link to="/admin/users"><Users />Kelola pengguna</Link></Button>
        <Button asChild variant="ghost"><a href="/app"><ExternalLink />Buka area pengguna</a></Button>
      </div>
    </section>

    <p className="max-w-3xl text-xs text-muted-foreground">
      Installer tidak menyimpan rahasia aplikasi dan tidak bisa membaca token pengguna (token yang disinkronkan dienkripsi di browser mereka): aplikasi pengguna berjalan di akun Cloudflare masing-masing. Rilis diunggah oleh alur kerja rilis ke bucket R2 installer.
    </p>
  </div>
}
