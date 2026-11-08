/** @jsxImportSource react */
import { useState } from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { SHIFT_LIMITS, type Shift } from '@/features/shifts/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'

type Dialog = { kind: 'form'; shift?: Shift } | { kind: 'delete'; shift: Shift }

const columns: Column<Shift>[] = [
  { id: 'name', header: 'Nama', sortable: true, cell: (s) => <span className="font-medium">{s.name}</span> },
  { id: 'start_time', header: 'Masuk', sortable: true, cell: (s) => <span className="tabular-nums">{s.start_time}</span> },
  { id: 'end_time', header: 'Pulang', sortable: true, cell: (s) => <span className="tabular-nums">{s.end_time}{s.end_time < s.start_time && <span className="ml-1 text-xs text-muted-foreground">(+1 hari)</span>}</span> },
  { id: 'employee_count', header: 'Karyawan', sortable: true, cell: (s) => <span className="tabular-nums text-muted-foreground">{s.employee_count}</span> },
]

function ShiftDialog({ shift, onClose, onDone }: { shift?: Shift; onClose: () => void; onDone: (message: string) => void }) {
  return <FormDialog title={shift ? `Ubah shift ${shift.name}` : 'Tambah shift'} description="Jam memakai zona waktu aplikasi. Jam pulang yang lebih awal dari jam masuk berarti shift berakhir keesokan harinya."
    submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      const body = { name: data.get('name'), start_time: data.get('start_time'), end_time: data.get('end_time') }
      await (shift ? request(`/api/admin/shifts/${shift.id}`, 'PUT', body) : request('/api/admin/shifts', 'POST', body))
      onDone(shift ? 'Shift diperbarui.' : 'Shift ditambahkan.')
    }}>
    <div className="space-y-2">
      <Label htmlFor="shift-name">Nama shift</Label>
      <Input id="shift-name" name="name" required maxLength={SHIFT_LIMITS.name} defaultValue={shift?.name} autoComplete="off" />
    </div>
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2"><Label htmlFor="shift-start">Jam masuk</Label><Input id="shift-start" name="start_time" type="time" required defaultValue={shift?.start_time ?? '08:00'} /></div>
      <div className="space-y-2"><Label htmlFor="shift-end">Jam pulang</Label><Input id="shift-end" name="end_time" type="time" required defaultValue={shift?.end_time ?? '16:00'} /></div>
    </div>
  </FormDialog>
}

export default function Shifts() {
  const table = useDataTable<Shift>({ endpoint: '/api/admin/shifts', defaultSort: 'start_time' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const done = (message: string) => { toast.success(message); setDialog(null) }

  async function remove(shift: Shift) {
    try { await request(`/api/admin/shifts/${shift.id}`, 'DELETE'); toast.success('Shift dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus shift.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Shift</h1><p className="text-sm text-muted-foreground">Jam kerja yang dipakai untuk menentukan keterlambatan. Karyawan tanpa shift tidak bisa absen.</p></div>
      <Button onClick={() => setDialog({ kind: 'form' })}><Plus />Tambah shift</Button>
    </div>

    <DataTable table={table} columns={columns} rowKey={(s) => s.id} searchPlaceholder="Cari shift…" empty="Belum ada shift."
      actions={(s) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${s.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'form', shift: s })}><Pencil />Ubah</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: 'delete', shift: s })}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />

    {dialog?.kind === 'form' && <ShiftDialog shift={dialog.shift} onClose={() => setDialog(null)} onDone={done} />}
    <AlertDialog open={dialog?.kind === 'delete'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus shift {dialog?.kind === 'delete' && dialog.shift.name}?</AlertDialogTitle>
          <AlertDialogDescription>{dialog?.kind === 'delete' && dialog.shift.employee_count > 0
            ? `Shift ini masih dipakai ${dialog.shift.employee_count} karyawan. Pindahkan mereka ke shift lain dahulu.`
            : 'Shift yang sudah dihapus tidak bisa dikembalikan.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={dialog?.kind === 'delete' && dialog.shift.employee_count > 0} onClick={() => { if (dialog?.kind === 'delete') void remove(dialog.shift) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
