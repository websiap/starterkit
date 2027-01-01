/** @jsxImportSource react */
import { useState } from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { dayOf } from '@/features/attendance/app/format'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { HOLIDAY_LIMITS, type Holiday } from '@/features/holidays/contract'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'

type Dialog = { kind: 'form'; holiday?: Holiday } | { kind: 'delete'; holiday: Holiday }

const weekday = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const columns: Column<Holiday>[] = [
  { id: 'date', header: 'Tanggal', sortable: true, cell: (h) => <span className="tabular-nums">{weekday.format(dayOf(h.date))}</span> },
  { id: 'name', header: 'Keterangan', sortable: true, cell: (h) => <span className="font-medium">{h.name}</span> },
]

function HolidayDialog({ holiday, onClose, onDone }: { holiday?: Holiday; onClose: () => void; onDone: (message: string) => void }) {
  return <FormDialog title={holiday ? 'Ubah hari libur' : 'Tambah hari libur'} description="Libur mingguan (seperti hari Minggu) mengikuti hari kerja di halaman Shift dan tidak perlu ditambahkan."
    submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      if (holiday) await request(`/api/admin/holidays/${holiday.date}`, 'PUT', { name: data.get('name') })
      else await request('/api/admin/holidays', 'POST', { date: data.get('date'), name: data.get('name') })
      onDone(holiday ? 'Hari libur diperbarui.' : 'Hari libur ditambahkan.')
    }}>
    <div className="space-y-2"><Label htmlFor="holiday-date">Tanggal</Label><Input id="holiday-date" name="date" type="date" required defaultValue={holiday?.date} disabled={!!holiday} /></div>
    <div className="space-y-2"><Label htmlFor="holiday-name">Keterangan</Label><Input id="holiday-name" name="name" required maxLength={HOLIDAY_LIMITS.name} defaultValue={holiday?.name} autoComplete="off" /></div>
  </FormDialog>
}

export default function Holidays() {
  const table = useDataTable<Holiday>({ endpoint: '/api/admin/holidays', defaultSort: '-date' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const done = (message: string) => { toast.success(message); setDialog(null) }

  async function remove(holiday: Holiday) {
    try { await request(`/api/admin/holidays/${holiday.date}`, 'DELETE'); toast.success('Hari libur dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus hari libur.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Hari libur</h1>
        <p className="text-sm text-muted-foreground">Pada hari libur, dan di luar hari kerja shift, tidak ada keterlambatan, dan seluruh jam kerja dihitung sebagai lembur. Absen tetap boleh. Untuk tanggal yang sudah lewat, tekan Hitung ulang di Rekap bulanan supaya absensi yang sudah tercatat ikut disesuaikan.</p>
      </div>
      <Button onClick={() => setDialog({ kind: 'form' })}><Plus />Tambah hari libur</Button>
    </div>

    <DataTable table={table} columns={columns} mobileCards rowKey={(h) => h.date} searchPlaceholder="Cari hari libur…" empty="Belum ada hari libur."
      actions={(h) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${h.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'form', holiday: h })}><Pencil />Ubah</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: 'delete', holiday: h })}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />

    {dialog?.kind === 'form' && <HolidayDialog holiday={dialog.holiday} onClose={() => setDialog(null)} onDone={done} />}
    <AlertDialog open={dialog?.kind === 'delete'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus {dialog?.kind === 'delete' && dialog.holiday.name}?</AlertDialogTitle>
          <AlertDialogDescription>Absen berikutnya pada tanggal itu dihitung sebagai hari kerja biasa.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (dialog?.kind === 'delete') void remove(dialog.holiday) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
