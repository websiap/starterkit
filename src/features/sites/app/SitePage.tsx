/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleArrowUp, Construction, KeyRound, LogIn, PauseCircle, Pause, Play, RefreshCw, RotateCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  CONNECTOR, connectorUpdate, manageSupported, markUpdates, SITE_LIMITS, UPDATE_KIND_LABEL,
  type ActivityEntry, type Client, type Ignore, type LoginResult, type RemoveResult, type Site, type Snapshot,
} from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, RequestError } from '@/ui/shared'
import { ago, CONNECTOR_ZIP, formatDateTime, resultVariant, selectClass } from './format'
import { MonitorTab } from '@/features/monitor/app/MonitorTab'
import { BackupTab } from '@/features/sitebackup/app/BackupTab'
import { CareTab } from './CareTab'
import { ComponentsTab, useManageResults } from './ComponentsTab'
import { unignore } from './IgnoreDialog'
import { ReconnectDialog } from './SiteDialogs'
import { syncSites } from './SiteList'
import { SiteStatus } from './SiteStatus'
import { UsersTab } from './UsersTab'

// SPEC section 5: one site, from stored data. Ringkasan, Pembaruan, Aktivitas, notes, and tags. Section 6: WP Admin.
// Section 9: Pemantauan (the monitor plugin). Section 10: Plugin & tema, Pengguna, Perawatan.

type SnapshotAnswer = { snapshot: Snapshot | null; synced_at: string | null; ignores: Ignore[] }
const TABS = ['ringkasan', 'pembaruan', 'plugin-tema', 'pengguna', 'perawatan', 'pemantauan', 'backup', 'aktivitas'] as const

export default function SitePage() {
  const { id } = useParams()
  const { data: site, error } = useQuery<Site>({
    queryKey: [`/api/sites/${id}`],
    refetchInterval: (query) => query.state.data?.busy ? 3_000 : false,
  })
  const { data: stored } = useQuery<SnapshotAnswer>({ queryKey: [`/api/sites/${id}/snapshot`], enabled: !!site })
  const { data: activity } = useQuery<ActivityEntry[]>({ queryKey: [`/api/sites/${id}/activity`], enabled: !!site })
  useManageResults(activity)

  // When a job of the site ends, its snapshot and activity changed.
  const queryClient = useQueryClient()
  const busy = useRef(false)
  useEffect(() => {
    if (busy.current && site && !site.busy) {
      void queryClient.invalidateQueries({ queryKey: [`/api/sites/${id}/snapshot`] })
      void queryClient.invalidateQueries({ queryKey: [`/api/sites/${id}/activity`] })
    }
    busy.current = !!site?.busy
  }, [site, id, queryClient])

  const { hash } = useLocation()
  const navigate = useNavigate()
  const tab = TABS.find(name => `#${name}` === hash) ?? 'ringkasan'
  // The tab list scrolls on a narrow screen: bring the open tab into view (a link to #perawatan lands on it).
  const tabList = useRef<HTMLDivElement>(null)
  const loaded = !!site
  useEffect(() => { tabList.current?.querySelector('[data-state=active]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [tab, loaded])

  if (error) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <h1 className="text-xl font-semibold">{error instanceof RequestError && error.status === 404 ? 'Situs tidak ditemukan.' : error.message}</h1>
    <Button variant="outline" asChild><Link to="/app/situs">Kembali ke Situs</Link></Button>
  </div>
  if (!site) return <p role="status" className="text-sm text-muted-foreground">Memuat situs…</p>

  const snapshot = stored?.snapshot ?? null
  const ignores = stored?.ignores ?? []
  // The updates to do, and the ones set aside (SPEC section 10: Abaikan pembaruan).
  const marked = snapshot && site.status !== 'pending' ? markUpdates(snapshot, ignores) : []
  const updates = marked.filter(update => !update.ignored)
  const ignored = marked.filter(update => update.ignored)
  const canSync = !!site.ajax_url && site.status !== 'paused'

  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/situs', label: 'Situs' }}
      title={<span className="flex flex-wrap items-center gap-2"><span className="min-w-0 break-words">{site.name}</span><SiteStatus site={site} /></span>}
      description={site.url && <a href={site.url} target="_blank" rel="noreferrer" className="break-all hover:underline">{site.url}</a>}
      actions={<>
        <Button disabled={site.status !== 'connected' || !site.login_user} onClick={() => openAdmin(site)}><LogIn />WP Admin</Button>
        <Button variant="outline" disabled={!canSync || site.busy} onClick={() => syncSites([site.id])}><RefreshCw />Sinkronkan</Button>
        <SiteActions site={site} />
      </>} />
    <Notice site={site} />
    {snapshot?.maintenance.on && manageSupported(snapshot) && site.status !== 'pending' && <MaintenanceNotice />}

    <Tabs value={tab} onValueChange={(value) => navigate({ hash: value === 'ringkasan' ? '' : value }, { replace: true })} className="space-y-4">
      <TabsList ref={tabList} className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
        <TabsTrigger value="pembaruan">Pembaruan{updates.length ? ` (${updates.length})` : ''}</TabsTrigger>
        <TabsTrigger value="plugin-tema">Plugin &amp; tema</TabsTrigger>
        <TabsTrigger value="pengguna">Pengguna WP</TabsTrigger>
        <TabsTrigger value="perawatan">Perawatan</TabsTrigger>
        <TabsTrigger value="pemantauan">Pemantauan</TabsTrigger>
        <TabsTrigger value="backup">Backup</TabsTrigger>
        <TabsTrigger value="aktivitas">Aktivitas</TabsTrigger>
      </TabsList>

      <TabsContent value="ringkasan" className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader><CardTitle>Versi</CardTitle></CardHeader>
          <CardContent className="divide-y text-sm">
            <Row label="WordPress">{snapshot?.wp ?? '-'}{snapshot?.core && <Badge variant="warning" className="ml-2">{snapshot.core} tersedia</Badge>}</Row>
            <Row label="PHP">{snapshot?.php ?? '-'}</Row>
            <Row label="Database">{snapshot?.db || '-'}</Row>
            <Row label="Connector Jagawp">{snapshot?.connector ?? '-'}{snapshot && connectorUpdate(snapshot) && <Badge variant="warning" className="ml-2">{CONNECTOR.version} tersedia</Badge>}</Row>
            <Row label="Plugin / tema">{snapshot ? `${snapshot.plugins.length} / ${snapshot.themes.length}` : '-'}</Row>
            <Row label="Perubahan file">{!snapshot ? '-' : snapshot.file_mods ? 'Diizinkan' : <span className="text-warning">Dilarang (DISALLOW_FILE_MODS)</span>}</Row>
            <Row label="Mode pemeliharaan">{!snapshot || !manageSupported(snapshot) ? '-' : snapshot.maintenance.on ? <Badge variant="warning">Menyala</Badge> : 'Mati'}</Row>
            <Row label="Sinkronisasi terakhir">{ago(site.last_sync_at)}</Row>
          </CardContent>
        </Card>
        <div className="min-w-0 space-y-4">
          <LoginUser site={site} admins={snapshot?.admins ?? []} />
          <Details key={`${site.client_id}\n${site.notes}\n${site.tags.join(',')}`} site={site} />
        </div>
      </TabsContent>

      <TabsContent value="pembaruan" className="space-y-3">
        {snapshot && connectorUpdate(snapshot) === 'manual' && <p className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          Connector Jagawp di situs ini ({snapshot.connector}) belum bisa memperbarui dirinya sendiri. Perbarui sekali secara manual:{' '}
          <a className="font-medium text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download>unduh connector {CONNECTOR.version}</a>,
          lalu di WP Admin buka Plugin › Tambah Baru › Unggah Plugin dan pilih Ganti yang terpasang. Setelah itu pembaruan connector berikutnya bisa dari dashboard.
        </p>}
        {updates.length ? <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Komponen</TableHead><TableHead>Jenis</TableHead><TableHead>Versi</TableHead></TableRow></TableHeader>
            <TableBody>{updates.map(update => <TableRow key={`${update.kind}:${update.file}`}>
              <TableCell className="font-medium whitespace-normal">{update.name}</TableCell>
              <TableCell>{UPDATE_KIND_LABEL[update.kind]}</TableCell>
              <TableCell>{update.from ? <>{update.from} → <b>{update.to}</b></> : '-'}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div> : null}
        {!!updates.length && (site.status === 'connected'
          ? <Button asChild><Link to={`/app/pembaruan?sites=${site.id}`}><CircleArrowUp />Pilih dan perbarui</Link></Button>
          : <p className="text-sm text-muted-foreground">Pembaruan bisa dijalankan setelah situs terhubung lagi.</p>)}
        {!updates.length && <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          {!snapshot ? 'Belum pernah disinkronkan.' : ignored.length ? 'Tidak ada pembaruan yang perlu dikerjakan.'
            : connectorUpdate(snapshot) ? 'Plugin, tema, dan WordPress sudah versi terbaru.' : 'Semua komponen sudah versi terbaru.'}
        </p>}
        {!!ignored.length && <section className="space-y-2" aria-label="Diabaikan">
          <h2 className="text-sm font-medium">Diabaikan <span className="text-muted-foreground">({ignored.length})</span></h2>
          <div className="divide-y rounded-xl border bg-card">{ignored.map(update => <div key={`${update.kind}:${update.file}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <div className="break-words font-medium">{update.name}</div>
              <div className="text-xs text-muted-foreground">{UPDATE_KIND_LABEL[update.kind]} · {update.from} → {update.to}</div>
            </div>
            <Badge variant="secondary">{update.ignored === 'all' ? 'Diabaikan di semua situs' : 'Diabaikan'}</Badge>
            <Button size="sm" variant="ghost" onClick={() => void unignore([{ site: site.id, kind: update.kind, file: update.file, version: update.to }])}>Batal abaikan</Button>
          </div>)}</div>
        </section>}
      </TabsContent>

      <TabsContent value="plugin-tema">
        <ComponentsTab site={site} snapshot={snapshot} ignores={ignores} />
      </TabsContent>

      <TabsContent value="pengguna">
        <UsersTab site={site} snapshot={snapshot} />
      </TabsContent>

      <TabsContent value="perawatan">
        <CareTab site={site} snapshot={snapshot} />
      </TabsContent>

      <TabsContent value="pemantauan">
        <MonitorTab siteId={site.id} />
      </TabsContent>

      <TabsContent value="backup">
        <BackupTab siteId={site.id} connected={site.status === 'connected'} />
      </TabsContent>

      <TabsContent value="aktivitas">
        {activity?.length ? <div className="divide-y rounded-xl border bg-card">{activity.map(entry =>
          <div key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
            <span className="w-32 shrink-0 text-xs text-muted-foreground">{formatDateTime(entry.at)}</span>
            <span className="min-w-0 flex-1 break-words"><b>{entry.action}</b>{entry.target && ` · ${entry.target}`} <span className="text-muted-foreground">oleh {entry.actor_name}</span>
              {entry.detail && <span className="block text-xs text-muted-foreground">{entry.detail}</span>}</span>
            <Badge variant={resultVariant(entry.result)}>{entry.result}</Badge>
          </div>)}</div>
          : <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Belum ada aktivitas.</p>}
      </TabsContent>
    </Tabs>
  </div>
}

const Row = ({ label, children }: { label: string; children: ReactNode }) =>
  <div className="flex justify-between gap-4 py-2"><span className="text-muted-foreground">{label}</span><span className="text-right">{children}</span></div>

function Notice({ site }: { site: Site }) {
  if (site.status === 'error') return <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
    <CircleAlert className="size-4 shrink-0 text-destructive" />
    <span className="min-w-0 flex-1"><b>Koneksi gagal.</b> {site.error} {site.last_sync_at && `Data di bawah dari sinkronisasi ${ago(site.last_sync_at)}.`}</span>
    {site.ajax_url && <Button size="sm" variant="outline" disabled={site.busy} onClick={() => syncSites([site.id])}><RotateCw />Coba lagi</Button>}
  </div>
  if (site.status === 'paused') return <div className="flex items-center gap-3 rounded-lg border bg-muted/50 p-3 text-sm">
    <PauseCircle className="size-4 shrink-0" /><span className="flex-1">Situs sedang dijeda. Tidak ada tugas yang dijalankan sampai dilanjutkan.</span>
  </div>
  if (site.status === 'pending' && !site.ajax_url) return <div className="flex items-center gap-3 rounded-lg border bg-muted/50 p-3 text-sm">
    <KeyRound className="size-4 shrink-0" /><span className="flex-1">Menunggu connector menempel kode koneksi. Kode hilang? Buat kode baru lewat Hubungkan ulang.</span>
  </div>
  return null
}

/** Maintenance mode left on is easy to forget, and visitors see nothing of the site: the page says so wherever it is opened. */
function MaintenanceNotice() {
  return <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
    <Construction className="size-4 shrink-0 text-warning" />
    <span className="min-w-0 flex-1"><b>Mode pemeliharaan menyala.</b> Pengunjung melihat halaman pemeliharaan, bukan situs.</span>
    <Button size="sm" variant="outline" asChild><Link to="#perawatan">Kelola</Link></Button>
  </div>
}

/**
 * WP Admin opens a tab at once, while the click still allows it, and points it at the one-time link when the
 * dashboard has it (valid 60 seconds). A browser that blocks the tab gets the link in the toast.
 */
async function openAdmin(site: Site) {
  const tab = window.open('', '_blank')
  if (tab) {
    tab.opener = null
    tab.document.title = 'WP Admin'
    tab.document.body.textContent = `Membuka WP Admin ${site.name}…`
  }
  try {
    const { url } = await request<LoginResult>(`/api/sites/${site.id}/login`, 'POST')
    if (tab) tab.location.replace(url)
    else toast.info('Browser memblokir tab baru.', { duration: 60_000, action: { label: 'Buka WP Admin', onClick: () => window.open(url, '_blank', 'noopener') } })
  } catch (error) {
    tab?.close()
    toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
  }
}

/** The administrator WP Admin signs in as, chosen from the last sync; saved when changed. */
function LoginUser({ site, admins }: { site: Site; admins: string[] }) {
  const [saving, setSaving] = useState(false)
  const choices = site.login_user && !admins.includes(site.login_user) ? [site.login_user, ...admins] : admins
  async function save(login_user: string) {
    setSaving(true)
    try {
      await request(`/api/sites/${site.id}`, 'PATCH', { login_user })
      toast.success('Pengguna login disimpan.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }
  return <Card className="min-w-0">
    <CardHeader><CardTitle>WP Admin</CardTitle></CardHeader>
    <CardContent className="space-y-2">
      <Label htmlFor="site-login-user">Pengguna untuk WP Admin</Label>
      <select id="site-login-user" className={`${selectClass} w-full`} value={site.login_user ?? ''} disabled={saving || !admins.length}
        onChange={(event) => save(event.target.value)}>
        {!site.login_user && <option value="">-</option>}
        {choices.map(user => <option key={user} value={user}>{user}{admins.includes(user) ? '' : ' (bukan administrator lagi)'}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{admins.length
        ? 'Dipilih dari administrator situs. Bawaannya administrator yang menghubungkan situs.'
        : 'Daftar administrator muncul setelah situs disinkronkan.'}</p>
    </CardContent>
  </Card>
}

/** The client, tags, and notes, saved together. */
function Details({ site }: { site: Site }) {
  const { data: clients } = useQuery<Client[]>({ queryKey: ['/api/clients'] })
  const [client, setClient] = useState(site.client_id === null ? '' : String(site.client_id))
  const [tags, setTags] = useState(site.tags.join(', '))
  const [notes, setNotes] = useState(site.notes)
  const [saving, setSaving] = useState(false)
  const clientId = client ? Number(client) : null
  const dirty = clientId !== site.client_id || tags !== site.tags.join(', ') || notes !== site.notes
  async function save() {
    setSaving(true)
    try {
      await request(`/api/sites/${site.id}`, 'PATCH', { client_id: clientId, tags, notes })
      toast.success('Klien, tag, dan catatan disimpan.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }
  return <Card className="min-w-0">
    <CardHeader><CardTitle>Klien, tag, dan catatan</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="site-client">Klien</Label>
        <select id="site-client" className={`${selectClass} w-full`} value={client} onChange={(event) => setClient(event.target.value)}>
          <option value="">Tanpa klien</option>
          {/* The site's client shows even before the list has loaded. */}
          {!clients && site.client_id !== null && <option value={site.client_id}>{site.client_name}</option>}
          {clients?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Satu situs punya paling banyak satu klien. <Link to="/app/klien" className="text-primary underline underline-offset-4">Kelola klien</Link></p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="site-tags">Tag</Label>
        <Input id="site-tags" value={tags} placeholder="toko, langganan" onChange={(event) => setTags(event.target.value)} />
        <p className="text-xs text-muted-foreground">Pisahkan dengan koma. Dipakai untuk filter di daftar situs.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="site-notes">Catatan</Label>
        <Textarea id="site-notes" rows={3} maxLength={SITE_LIMITS.notes} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>
      <Button disabled={!dirty || saving} onClick={save}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
    </CardContent>
  </Card>
}

function SiteActions({ site }: { site: Site }) {
  const [open, setOpen] = useState<'reconnect' | 'remove' | null>(null)
  const navigate = useNavigate()
  async function pause(paused: boolean) {
    try {
      await request(`/api/sites/${site.id}/pause`, 'POST', { paused })
      toast.success(paused ? 'Situs dijeda.' : 'Situs dilanjutkan dan sedang disinkronkan.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    }
  }
  async function remove() {
    const result = await request<RemoveResult>(`/api/sites/${site.id}`, 'DELETE')
    if (result.forgotten || !site.url) toast.success(`${site.name} dihapus.`)
    else toast.warning(`${site.name} dihapus dari dashboard. Situs tidak bisa dihubungi, jadi hapus plugin Connector Jagawp di sana secara manual.`)
    navigate('/app/situs')
  }
  const paused = site.status === 'paused'
  return <>
    <RowActions label={`Aksi untuk ${site.name}`}
      actions={[
        { label: 'Hubungkan ulang', icon: KeyRound, onSelect: () => setOpen('reconnect') },
        paused ? { label: 'Lanjutkan', icon: Play, onSelect: () => pause(false) }
          : { label: 'Jeda', icon: Pause, onSelect: () => pause(true), disabled: site.status !== 'connected' && site.status !== 'error' },
      ]}
      danger={[{ label: 'Hapus situs', icon: Trash2, onSelect: () => setOpen('remove') }]} />
    {open === 'reconnect' && <ReconnectDialog site={site} onClose={() => setOpen(null)} />}
    <ConfirmDialog open={open === 'remove'} onOpenChange={(value) => { if (!value) setOpen(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${site.name}?`} onConfirm={remove}
      description="Dashboard meminta connector menghapus kuncinya bila situs bisa dihubungi. Situs dihapus dari dashboard dalam kedua kasus; catatan aktivitasnya tetap disimpan." />
  </>
}
