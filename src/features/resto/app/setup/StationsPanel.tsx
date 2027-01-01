/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { OutletScreen, Station } from '../../contract'
import { ResponsiveTable } from '../MobileCards'

type Dialog = { kind: 'create' } | { kind: 'edit'; station: Station }

/** Kitchen stations of one outlet. Archived stations stay in the list so they can come back. */
export default function StationsPanel({ outletId, hideHeading = false }: { outletId: number; hideHeading?: boolean }) {
  const base = `/api/resto/outlets/${outletId}/stations`
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [base] })
  const screens = useQuery<{ screens: OutletScreen[] }>({ queryKey: [`/api/resto/outlets/${outletId}/screens`] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  async function setActive(station: Station, active: boolean) {
    try { await request(`${base}/${station.id}`, 'PUT', { active }); toast.success(active ? `${station.name} diaktifkan kembali.` : `${station.name} diarsipkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }

  const allStations = stations.data?.stations ?? []
  const archivedCount = allStations.filter((s) => !s.active).length
  const visibleStations = showArchived ? allStations : allStations.filter((s) => s.active)
  const kitchenScreens = screens.data?.screens.filter((sc) => !sc.revoked && sc.kind === 'kitchen') ?? []
  const screensFor = (stationId: number) => kitchenScreens.filter((sc) => sc.stationIds.length === 0 || sc.stationIds.includes(stationId))

  return <section className="space-y-4" aria-labelledby={hideHeading ? undefined : 'stations-title'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        {!hideHeading && <h2 id="stations-title" className="text-lg font-semibold">Stasiun dapur</h2>}
        <p className="text-sm text-muted-foreground">Tujuan produksi menu, misalnya Grill atau Bar. Nama unik di outlet ini.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {archivedCount > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />
          <span>Tampilkan arsip ({archivedCount})</span>
        </label>}
        <Button onClick={() => setDialog({ kind: 'create' })} disabled={!stations.data}><Plus />Tambah stasiun</Button>
      </div>
    </div>
    {stations.isPending && <Skeleton className="h-24 w-full" />}
    {stations.isError && <Alert variant="destructive" role="alert"><AlertDescription>{stations.error.message}</AlertDescription></Alert>}
    {stations.data && <ResponsiveTable
      rows={visibleStations}
      rowKey={(s) => s.id}
      empty={allStations.length ? 'Semua stasiun diarsipkan.' : 'Belum ada stasiun.'}
      cardTitle={(s) => <div className="font-medium">{s.name}</div>}
      cardFields={[
        {
          id: 'screens', label: 'Layar', className: 'text-muted-foreground',
          cell: (s) => {
            const linked = screensFor(s.id)
            return linked.length ? linked.map((sc) => sc.name).join(', ') : 'Belum ada layar dapur'
          },
        },
        { id: 'status', label: 'Status', cell: (s) => <Badge variant={s.active ? 'outline' : 'secondary'}>{s.active ? 'Aktif' : 'Diarsipkan'}</Badge> },
      ]}
      columns={[
        { id: 'name', header: 'Nama', cellClassName: 'font-medium', cell: (s) => s.name },
        {
          id: 'screens', header: 'Layar terhubung', cellClassName: 'text-sm text-muted-foreground',
          cell: (s) => {
            const linked = screensFor(s.id)
            return linked.length ? linked.map((sc) => sc.name).join(', ') : 'Belum ada layar dapur'
          },
        },
        { id: 'status', header: 'Status', cell: (s) => <Badge variant={s.active ? 'outline' : 'secondary'}>{s.active ? 'Aktif' : 'Diarsipkan'}</Badge> },
      ]}
      actions={(s) => <span className="inline-flex gap-1">
        <Button variant="ghost" size="icon" className="size-9" aria-label={`Ubah ${s.name}`} onClick={() => setDialog({ kind: 'edit', station: s })}><Pencil className="size-4" /></Button>
        <Button variant="ghost" size="icon" className="size-9" aria-label={`${s.active ? 'Arsipkan' : 'Aktifkan kembali'} ${s.name}`} onClick={() => void setActive(s, !s.active)}>{s.active ? <Archive className="size-4" /> : <ArchiveRestore className="size-4" />}</Button>
      </span>}
    />}
    {dialog?.kind === 'create' && <FormDialog title="Tambah stasiun" description="Nama stasiun dapur di outlet ini." submit="Tambah" busyLabel="Menambah…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(base, 'POST', { name: data.get('name') }); toast.success(`${data.get('name')} ditambahkan.`); setDialog(null) }}>
      <div className="grid gap-2"><Label htmlFor="station-name">Nama</Label><Input id="station-name" name="name" required maxLength={50} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'edit' && <FormDialog title={`Ubah ${dialog.station.name}`} description="Mengganti nama tidak mengubah pesanan yang sudah dibuat." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(`${base}/${dialog.station.id}`, 'PUT', { name: data.get('name') }); toast.success('Stasiun disimpan.'); setDialog(null) }}>
      <div className="grid gap-2"><Label htmlFor="station-edit-name">Nama</Label><Input id="station-edit-name" name="name" required maxLength={50} defaultValue={dialog.station.name} autoComplete="off" /></div>
    </FormDialog>}
  </section>
}
