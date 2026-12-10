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
import { Table as Grid, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { Table } from '../../contract'

type Dialog = { kind: 'create' } | { kind: 'edit'; table: Table }

const fields = (data: FormData) => ({ label: data.get('label'), area: data.get('area'), capacity: data.get('capacity') ? Number(data.get('capacity')) : null })

function TableFields({ table }: { table?: Table }) {
  return <>
    <div className="space-y-2"><Label htmlFor="table-label">Label</Label><Input id="table-label" name="label" required maxLength={20} defaultValue={table?.label} autoComplete="off" /></div>
    <div className="space-y-2"><Label htmlFor="table-area">Area (opsional)</Label><Input id="table-area" name="area" maxLength={50} defaultValue={table?.area} autoComplete="off" /></div>
    <div className="space-y-2"><Label htmlFor="table-capacity">Kapasitas (opsional)</Label><Input id="table-capacity" name="capacity" type="number" inputMode="numeric" min={1} max={500} step={1} defaultValue={table?.capacity ?? ''} /></div>
  </>
}

/** Tables of one outlet. A table with unfinished bills cannot be archived (the server says so). */
export default function TablesPanel({ outletId }: { outletId: number }) {
  const base = `/api/resto/outlets/${outletId}/tables`
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [base] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  async function setActive(table: Table, active: boolean) {
    try { await request(`${base}/${table.id}`, 'PUT', { active }); toast.success(active ? `Meja ${table.label} diaktifkan kembali.` : `Meja ${table.label} diarsipkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  return <section className="space-y-3" aria-labelledby="tables-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h2 id="tables-title" className="text-lg font-semibold">Meja</h2><p className="text-sm text-muted-foreground">Label meja unik di outlet ini. Meja yang diarsipkan tidak bisa dipakai pesanan baru.</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })} disabled={!tables.data}><Plus />Tambah meja</Button>
    </div>
    {tables.isPending && <Skeleton className="h-24 w-full" />}
    {tables.isError && <Alert variant="destructive" role="alert"><AlertDescription>{tables.error.message}</AlertDescription></Alert>}
    {tables.data && <Grid>
      <TableHeader><TableRow><TableHead>Label</TableHead><TableHead>Area</TableHead><TableHead>Kapasitas</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!tables.data.tables.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Belum ada meja.</TableCell></TableRow>}
        {tables.data.tables.map((t) => <TableRow key={t.id}>
          <TableCell className="font-medium">{t.label}</TableCell>
          <TableCell className="text-muted-foreground">{t.area || '—'}</TableCell>
          <TableCell>{t.capacity ?? '—'}</TableCell>
          <TableCell><Badge variant={t.active ? 'outline' : 'secondary'}>{t.active ? 'Aktif' : 'Diarsipkan'}</Badge></TableCell>
          <TableCell className="text-right"><span className="inline-flex gap-1">
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah meja ${t.label}`} onClick={() => setDialog({ kind: 'edit', table: t })}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`${t.active ? 'Arsipkan' : 'Aktifkan kembali'} meja ${t.label}`} onClick={() => void setActive(t, !t.active)}>{t.active ? <Archive /> : <ArchiveRestore />}</Button>
          </span></TableCell>
        </TableRow>)}
      </TableBody>
    </Grid>}
    {dialog?.kind === 'create' && <FormDialog title="Tambah meja" description="Label, area, dan kapasitas meja." submit="Tambah" busyLabel="Menambah…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(base, 'POST', fields(data)); toast.success(`Meja ${data.get('label')} ditambahkan.`); setDialog(null) }}>
      <TableFields />
    </FormDialog>}
    {dialog?.kind === 'edit' && <FormDialog title={`Ubah meja ${dialog.table.label}`} description="Pesanan yang sudah dibuat tetap menunjuk meja ini." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(`${base}/${dialog.table.id}`, 'PUT', fields(data)); toast.success('Meja disimpan.'); setDialog(null) }}>
      <TableFields table={dialog.table} />
    </FormDialog>}
  </section>
}
