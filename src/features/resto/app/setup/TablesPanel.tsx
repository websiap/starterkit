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
import { Table as Grid, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import { batchLabels, MAX_TABLE_BATCH, type Table } from '../../contract'

type Dialog = { kind: 'create' } | { kind: 'edit'; table: Table }

const fields = (data: FormData) => ({ label: data.get('label'), area: data.get('area'), capacity: data.get('capacity') ? Number(data.get('capacity')) : null })

function TableFields({ table }: { table?: Table }) {
  return <>
    <div className="space-y-2"><Label htmlFor="table-label">Label</Label><Input id="table-label" name="label" required maxLength={20} defaultValue={table?.label} autoComplete="off" /></div>
    <div className="space-y-2"><Label htmlFor="table-area">Area (opsional)</Label><Input id="table-area" name="area" maxLength={50} defaultValue={table?.area} autoComplete="off" /></div>
    <div className="space-y-2"><Label htmlFor="table-capacity">Kapasitas (opsional)</Label><Input id="table-capacity" name="capacity" type="number" inputMode="numeric" min={1} max={500} step={1} defaultValue={table?.capacity ?? ''} /></div>
  </>
}

/** The next number of a series: one past the highest label "<prefix><number>" the outlet has (prefix ignoring case). */
function nextNumber(tables: Table[], prefix: string): number {
  const head = prefix.toLowerCase()
  let highest = 0
  for (const t of tables) {
    const label = t.label.toLowerCase()
    if (!label.startsWith(head)) continue
    const rest = label.slice(head.length)
    if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest))
  }
  return highest + 1
}

/** A few labels and the last one, so a long list stays one line. */
const sample = (labels: string[]) => labels.length <= 6 ? labels.join(', ') : `${labels.slice(0, 3).join(', ')}, …, ${labels[labels.length - 1]}`

/** "Tambah meja": one table, or a numbered range at once ("A1"–"A20") that skips labels the outlet already has. */
function CreateDialog({ base, tables, onClose }: { base: string; tables: Table[]; onClose: () => void }) {
  const [many, setMany] = useState(false)
  const [prefix, setPrefix] = useState('')
  const [from, setFrom] = useState(() => String(nextNumber(tables, '')))
  const [to, setTo] = useState(() => String(nextNumber(tables, '') + 9))
  const changePrefix = (value: string) => {
    setPrefix(value)
    const next = nextNumber(tables, value.trimStart())
    setFrom(String(next)); setTo(String(next + 9))
  }
  const start = Number(from), end = Number(to)
  const whole = (n: number, raw: string) => raw !== '' && Number.isInteger(n) && n >= 0 && n <= 9999
  const rangeError = !whole(start, from) || !whole(end, to) ? 'Isi nomor 0–9999.' : end < start ? 'Nomor akhir harus sama atau lebih besar dari nomor awal.' : end - start + 1 > MAX_TABLE_BATCH ? `Paling banyak ${MAX_TABLE_BATCH} meja sekaligus.` : ''
  const labels = rangeError ? [] : batchLabels(prefix.trimStart(), start, end)
  const taken = new Set(tables.map((t) => t.label.toLowerCase()))
  const fresh = labels.filter((l) => !taken.has(l.toLowerCase()))
  const skipped = labels.filter((l) => taken.has(l.toLowerCase()))
  return <FormDialog title="Tambah meja" description={many ? 'Meja bernomor urut sekaligus. Label yang sudah ada dilewati.' : 'Label, area, dan kapasitas meja.'}
    submit={many ? (fresh.length ? `Tambah ${fresh.length} meja` : 'Tambah') : 'Tambah'} busyLabel="Menambah…" canSubmit={!many || fresh.length > 0} onClose={onClose}
    onSubmit={async (data) => {
      if (!many) { await request(base, 'POST', fields(data)); toast.success(`Meja ${data.get('label')} ditambahkan.`); onClose(); return }
      const { area, capacity } = fields(data)
      const result = await request<{ created: number; skipped: string[] }>(`${base}/bulk`, 'POST', { from: start, to: end, prefix, area, capacity })
      toast.success(`${result.created} meja ditambahkan.${result.skipped.length ? ` ${result.skipped.length} sudah ada, dilewati.` : ''}`)
      onClose()
    }}>
    <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1" role="tablist" aria-label="Cara menambah meja">
      {[false, true].map((m) => <Button key={String(m)} type="button" size="sm" role="tab" aria-selected={many === m} variant={many === m ? 'default' : 'ghost'} onClick={() => setMany(m)}>{m ? 'Banyak sekaligus' : 'Satu meja'}</Button>)}
    </div>
    {!many ? <TableFields /> : <>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-2"><Label htmlFor="batch-prefix">Awalan</Label><Input id="batch-prefix" value={prefix} onChange={(e) => changePrefix(e.target.value)} maxLength={10} placeholder="mis. A" autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="batch-from">Dari nomor</Label><Input id="batch-from" value={from} onChange={(e) => setFrom(e.target.value)} type="number" inputMode="numeric" min={0} max={9999} step={1} required /></div>
        <div className="space-y-2"><Label htmlFor="batch-to">Sampai</Label><Input id="batch-to" value={to} onChange={(e) => setTo(e.target.value)} type="number" inputMode="numeric" min={0} max={9999} step={1} required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="table-area">Area (opsional)</Label><Input id="table-area" name="area" maxLength={50} autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="table-capacity">Kapasitas (opsional)</Label><Input id="table-capacity" name="capacity" type="number" inputMode="numeric" min={1} max={500} step={1} /></div>
      </div>
      <div className="rounded-md border p-3 text-sm" aria-live="polite">
        {rangeError ? <p className="text-destructive">{rangeError}</p> : <>
          <p>{fresh.length ? <>Akan dibuat <strong>{fresh.length} meja</strong>: {sample(fresh)}</> : 'Semua label ini sudah ada.'}</p>
          {skipped.length > 0 && <p className="mt-1 text-muted-foreground">Sudah ada, dilewati: {sample(skipped)}</p>}
        </>}
      </div>
    </>}
  </FormDialog>
}

/** Tables of one outlet. A table with unfinished bills cannot be archived (the server says so). */
export default function TablesPanel({ outletId, hideHeading = false }: { outletId: number; hideHeading?: boolean }) {
  const base = `/api/resto/outlets/${outletId}/tables`
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [base] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  async function setActive(table: Table, active: boolean) {
    try { await request(`${base}/${table.id}`, 'PUT', { active }); toast.success(active ? `Meja ${table.label} diaktifkan kembali.` : `Meja ${table.label} diarsipkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }
  const allTables = tables.data?.tables ?? []
  const archivedCount = allTables.filter((t) => !t.active).length
  const visibleTables = showArchived ? allTables : allTables.filter((t) => t.active)
  return <section className="space-y-3" aria-labelledby={hideHeading ? undefined : 'tables-title'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        {!hideHeading && <h2 id="tables-title" className="text-lg font-semibold">Meja</h2>}
        <p className="text-sm text-muted-foreground">Label meja unik di outlet ini. Meja yang diarsipkan tidak bisa dipakai pesanan baru.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {archivedCount > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />
          <span>Tampilkan arsip ({archivedCount})</span>
        </label>}
        <Button onClick={() => setDialog({ kind: 'create' })} disabled={!tables.data}><Plus />Tambah meja</Button>
      </div>
    </div>
    {tables.isPending && <Skeleton className="h-24 w-full" />}
    {tables.isError && <Alert variant="destructive" role="alert"><AlertDescription>{tables.error.message}</AlertDescription></Alert>}
    {tables.data && <Grid>
      <TableHeader><TableRow><TableHead>Label</TableHead><TableHead>Area</TableHead><TableHead>Kapasitas</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!visibleTables.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">{allTables.length ? 'Semua meja diarsipkan.' : 'Belum ada meja.'}</TableCell></TableRow>}
        {visibleTables.map((t) => <TableRow key={t.id}>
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
    {dialog?.kind === 'create' && tables.data && <CreateDialog base={base} tables={tables.data.tables} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'edit' && <FormDialog title={`Ubah meja ${dialog.table.label}`} description="Pesanan yang sudah dibuat tetap menunjuk meja ini." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => { await request(`${base}/${dialog.table.id}`, 'PUT', fields(data)); toast.success('Meja disimpan.'); setDialog(null) }}>
      <TableFields table={dialog.table} />
    </FormDialog>}
  </section>
}
