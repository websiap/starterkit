/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BellOff, CircleArrowUp, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
  IGNORABLE, UPDATE_KIND_LABEL, updateKey,
  type AvailableUpdate, type BatchResult, type BatchSummary, type IgnoreItem,
} from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { formatDateTime } from './format'
import { IgnoreDialog, unignore } from './IgnoreDialog'

// SPEC section 7: every update the connected sites' last syncs offer, grouped by component or by site. `?sites=1,2`
// narrows it to some sites (the site page's "Pilih dan perbarui", the site list's selection). Section 10: ignored updates
// are left out unless asked for, and can be shown again from here.

/** What the page needs of `GET /api/backup` (the sitebackup plugin; absent when it is disabled). */
type BackupStorage = { storage: { configured: boolean } }
type Refused = { site: number; name: string; error: string }

type Group = { key: string; title: string; detail: string; items: AvailableUpdate[] }

function groupsOf(updates: AvailableUpdate[], by: 'komponen' | 'situs'): Group[] {
  const groups = new Map<string, Group>()
  for (const update of updates) {
    const key = by === 'komponen' ? `${update.kind}:${update.file}` : String(update.site)
    const title = by === 'situs' ? update.site_name : update.kind === 'translation' ? 'Terjemahan' : update.name
    const group = groups.get(key) ?? { key, title, detail: '', items: [] }
    group.items.push(update)
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(group => ({ ...group, detail: by === 'komponen' ? `${UPDATE_KIND_LABEL[group.items[0].kind]} · ${group.items.length} situs` : `${group.items.length} item` }))
    .sort((a, b) => by === 'komponen' ? b.items.length - a.items.length || a.title.localeCompare(b.title) : 0)
}

export default function UpdatesPage() {
  const { data, error } = useQuery<AvailableUpdate[]>({ queryKey: ['/api/updates'] })
  const [params] = useSearchParams()
  const only = (params.get('sites') ?? '').split(',').map(Number).filter(id => Number.isSafeInteger(id) && id > 0)
  const [by, setBy] = useState<'komponen' | 'situs'>('komponen')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [backupFirst, setBackupFirst] = useState(true)
  const { data: backups } = useQuery<BackupStorage>({ queryKey: ['/api/backup'], retry: false })
  const [showIgnored, setShowIgnored] = useState(false)
  const [ignoring, setIgnoring] = useState(false)
  const navigate = useNavigate()

  const all = (data ?? []).filter(update => !only.length || only.includes(update.site))
  const ignored = all.filter(update => update.ignored)
  const updates = all.filter(update => !update.ignored)
  const shown = showIgnored ? all : updates
  const free = updates.filter(update => !update.running)
  const chosen = free.filter(update => picked.has(updateKey(update)))
  const sites = new Set(chosen.map(update => update.site)).size
  // What can be set aside among the chosen: not the translations of a site, nor the connector's own update.
  const ignorable = chosen.filter(update => IGNORABLE.includes(update.kind))
  const toIgnore: IgnoreItem[] = ignorable.map(({ site, kind, file, to }) => ({ site, kind, file, version: to }))
  const set = (keys: string[], on: boolean) => setPicked(old => {
    const next = new Set(old)
    for (const key of keys) { if (on) next.add(key); else next.delete(key) }
    return next
  })

  async function run() {
    const withBackup = backupFirst && !!backups?.storage.configured
    const result = await request<BatchResult & { refused?: Refused[] }>(withBackup ? '/api/backup/updates' : '/api/batches', 'POST',
      { items: chosen.map(({ site, kind, file }) => ({ site, kind, file })) })
    if (result.refused?.length) toast.warning(`Pembaruan tidak dimulai di ${result.refused.map(site => `${site.name} (${site.error})`).join('; ')}`)
    if (result.skipped) toast.warning(`${result.skipped} pembaruan dilewati: sudah tidak tersedia di situs atau sedang berjalan.`)
    setPicked(new Set())
    navigate(`/app/pembaruan/${result.batch}`)
  }

  return <div className="space-y-6">
    <PageHeader title="Pembaruan"
      description={data && `${updates.length} pembaruan tersedia di ${new Set(updates.map(update => update.site)).size} situs, dari sinkronisasi terakhir tiap situs.${ignored.length ? ` ${ignored.length} diabaikan.` : ''}`}
      actions={<>
        <Button variant="outline" disabled={!toIgnore.length} onClick={() => setIgnoring(true)}><BellOff />Abaikan{toIgnore.length ? ` (${toIgnore.length})` : ''}</Button>
        <Button disabled={!chosen.length} onClick={() => setConfirming(true)}><CircleArrowUp />Perbarui{chosen.length ? ` (${chosen.length})` : ''}</Button>
      </>} />

    <div className="flex flex-wrap items-center gap-2">
      <Tabs value={by} onValueChange={(value) => setBy(value as typeof by)}>
        <TabsList><TabsTrigger value="komponen">Per komponen</TabsTrigger><TabsTrigger value="situs">Per situs</TabsTrigger></TabsList>
      </Tabs>
      <Button variant="ghost" size="sm" disabled={!free.length} onClick={() => setPicked(chosen.length === free.length ? new Set() : new Set(free.map(updateKey)))}>
        {free.length && chosen.length === free.length ? 'Batal pilih semua' : 'Pilih semua'}
      </Button>
      {!!ignored.length && <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={showIgnored} onCheckedChange={(value) => setShowIgnored(value === true)} />Tampilkan yang diabaikan ({ignored.length})
      </label>}
      {!!only.length && <>
        <Badge variant="secondary">Hanya {only.length} situs terpilih</Badge>
        <Link to="/app/pembaruan" className="text-sm underline">Tampilkan semua</Link>
      </>}
    </div>

    {error ? <p className="text-sm text-destructive">{error.message}</p>
      : !data ? <p role="status" className="text-sm text-muted-foreground">Memuat pembaruan…</p>
        : !shown.length ? <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          {ignored.length ? 'Tidak ada pembaruan yang perlu dikerjakan.' : 'Semua situs sudah versi terbaru.'}</p>
          : <div className="grid items-start gap-4 lg:grid-cols-2">{groupsOf(shown, by).map(group => {
            const keys = group.items.filter(update => !update.running && !update.ignored).map(updateKey)
            const all = keys.length > 0 && keys.every(key => picked.has(key))
            const some = keys.some(key => picked.has(key))
            return <section key={group.key} className="min-w-0 rounded-xl border bg-card">
              <label className="flex items-center gap-3 border-b px-4 py-3">
                <Checkbox aria-label={`Pilih ${group.title}`} disabled={!keys.length} checked={all ? true : some ? 'indeterminate' : false}
                  onCheckedChange={(value) => set(keys, value === true)} />
                <span className="min-w-0 flex-1 truncate font-medium">{group.title}</span>
                <span className="shrink-0 text-sm text-muted-foreground">{group.detail}</span>
              </label>
              <div className="divide-y">{group.items.map(update => {
                const key = updateKey(update)
                const label = by === 'komponen' ? (update.kind === 'translation' ? `${update.site_name} · ${update.name}` : update.site_name) : update.name
                // An ignored update is not chosen: it has no box, only a way back.
                if (update.ignored) return <div key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                  <span className="min-w-0 flex-1 basis-40 break-words text-muted-foreground">{label}{by === 'situs' && <> · {UPDATE_KIND_LABEL[update.kind]}</>}
                    {' '}<span className="whitespace-nowrap">{update.from} → {update.to}</span></span>
                  <Badge variant="secondary">{update.ignored === 'all' ? 'Diabaikan di semua situs' : 'Diabaikan'}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => void unignore([{ site: update.site, kind: update.kind, file: update.file, version: update.to }])}>Batal abaikan</Button>
                </div>
                return <label key={key} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <Checkbox aria-label={`Pilih ${update.name} di ${update.site_name}`} disabled={update.running} checked={!update.running && picked.has(key)} onCheckedChange={(value) => set([key], value === true)} />
                  <span className="min-w-0 flex-1 break-words">{label}{by === 'situs' && <span className="text-muted-foreground"> · {UPDATE_KIND_LABEL[update.kind]}</span>}</span>
                  {update.running ? <Badge variant="secondary">Sedang diperbarui</Badge>
                    : update.from && <span className="shrink-0 whitespace-nowrap text-muted-foreground">{update.from} → <b className="text-foreground">{update.to}</b></span>}
                </label>
              })}</div>
            </section>
          })}</div>}

    <RecentBatches />

    {ignoring && <IgnoreDialog items={toIgnore} what={ignorable.length === 1 ? `pembaruan ${ignorable[0].name}` : `${ignorable.length} pembaruan`}
      onDone={() => setPicked(new Set())} onClose={() => setIgnoring(false)} />}
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Jalankan pembaruan?" confirmLabel="Perbarui" onConfirm={run}
      description={`${chosen.length} pembaruan di ${sites} situs. Tiap situs diperbarui berurutan: plugin, tema, terjemahan, lalu WordPress.`}>
      <p className="text-sm text-muted-foreground">Beranda tiap situs dibuka sebelum dan sesudah setiap item. Jika beranda yang tadinya normal menjadi error, sisa pembaruan situs itu dibatalkan.</p>
      {backups?.storage.configured
        ? <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
          <Checkbox className="mt-0.5" checked={backupFirst} onCheckedChange={(value) => setBackupFirst(value === true)} />
          <span><b>Backup dulu</b><span className="block text-muted-foreground">Tiap situs di-backup sebelum diperbarui. Jika backup gagal, pembaruan situs itu tidak dijalankan.</span></span>
        </label>
        : backups && <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>Backup situs belum diatur, jadi pembaruan berjalan tanpa backup. Atur di Pengaturan &gt; Backup situs (S3).</span>
        </div>}
    </ConfirmDialog>
  </div>
}

/** The latest batches, so a closed batch page can be found again. */
function RecentBatches() {
  const { data } = useQuery<BatchSummary[]>({ queryKey: ['/api/batches'] })
  if (!data?.length) return null
  return <section className="space-y-2">
    <h2 className="text-sm font-medium text-muted-foreground">Tugas pembaruan terakhir</h2>
    <div className="divide-y rounded-xl border bg-card">{data.map(batch => <Link key={batch.id} to={`/app/pembaruan/${batch.id}`}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm hover:bg-muted/50">
      <span className="w-32 shrink-0 text-muted-foreground">{formatDateTime(batch.created_at)}</span>
      <span className="min-w-0 flex-1">{batch.items} item di {batch.sites} situs <span className="text-muted-foreground">oleh {batch.actor}</span></span>
      {batch.finished < batch.items ? <Badge variant="secondary">{batch.finished} dari {batch.items}</Badge>
        : batch.failed ? <Badge variant="destructive">{batch.failed} gagal</Badge> : <Badge variant="success">Selesai</Badge>}
    </Link>)}</div>
  </section>
}
