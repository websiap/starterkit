/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { Station } from '../../contract'

type Dialog = { kind: 'create' } | { kind: 'edit'; station: Station }

/** Kitchen stations of one outlet. Archived stations stay in the list so they can come back. */
export default function StationsPanel({ outletId }: { outletId: number }) {
  const base = `/api/resto/outlets/${outletId}/stations`
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [base] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  async function setActive(station: Station, active: boolean) {
    try { await request(`${base}/${station.id}`, 'PUT', { active }); toast.success(active ? `${station.name} diaktifkan kembali.` : `${station.name} diarsipkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  return <section className="space-y-3" aria-labelledby="stations-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h2 id="stations-title" className="text-lg font-semibold">Stasiun dapur</h2><p className="text-sm text-muted-foreground">Tujuan produksi menu, misalnya Grill atau Bar. Nama unik di outlet ini.</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })} disabled={!stations.data}><Plus />Tambah stasiun</Button>
    </div>
    {stations.isPending && <Skeleton className="h-24 w-full" />}
    {stations.isError && <Alert variant="destructive" role="alert"><AlertDescription>{stations.error.message}</AlertDescription></Alert>}
    {stations.data && <Table>
      <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!stations.data.stations.length && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Belum ada stasiun.</TableCell></TableRow>}
        {stations.data.stations.map((s) => <TableRow key={s.id}>
          <TableCell className="font-medium">{s.name}</TableCell>
          <TableCell><Badge variant={s.active ? 'outline' : 'secondary'}>{s.active ? 'Aktif' : 'Diarsipkan'}</Badge></TableCell>
          <TableCell className="text-right"><span className="inline-flex gap-1">
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah ${s.name}`} onClick={() => setDialog({ kind: 'edit', station: s })}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`${s.active ? 'Arsipkan' : 'Aktifkan kembali'} ${s.name}`} onClick={() => void setActive(s, !s.active)}>{s.active ? <Archive /> : <ArchiveRestore />}</Button>
          </span></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}
    {dialog?.kind === 'create' && <FormDialog title="Tambah stasiun" description="Nama stasiun dapur di outlet ini." submit="Tambah" busyLabel="Menambah…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(base, 'POST', { name: data.get('name') }); toast.success(`${data.get('name')} ditambahkan.`); setDialog(null) }}>
      <div className="space-y-2"><Label htmlFor="station-name">Nama</Label><Input id="station-name" name="name" required maxLength={50} autoComplete="off" /></div>
    </FormDialog>}
    {dialog?.kind === 'edit' && <FormDialog title={`Ubah ${dialog.station.name}`} description="Mengganti nama tidak mengubah pesanan yang sudah dibuat." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(`${base}/${dialog.station.id}`, 'PUT', { name: data.get('name') }); toast.success('Stasiun disimpan.'); setDialog(null) }}>
      <div className="space-y-2"><Label htmlFor="station-edit-name">Nama</Label><Input id="station-edit-name" name="name" required maxLength={50} defaultValue={dialog.station.name} autoComplete="off" /></div>
    </FormDialog>}
  </section>
}
