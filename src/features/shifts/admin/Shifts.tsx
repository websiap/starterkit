/** @jsxImportSource react */
import { useState } from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { SHIFT_LIMITS, SHIFT_SET_PARTS, TIME, isShiftSetParts, shiftSet, type Shift } from '@/features/shifts/contract'
import { useSettings } from '@/features/attendance/admin/useSettings'
import { utcToLocalInput } from '@/features/common/time'
import { DEFAULT_WORK_DAYS, WEEKDAYS, workDaysLabel } from '@/features/shifts/work-days'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'

type Dialog = { kind: 'form'; shift?: Shift } | { kind: 'delete'; shift: Shift }

const columns: Column<Shift>[] = [
  { id: 'name', header: 'Nama', sortable: true, cell: (s) => <span className="font-medium">{s.name}</span> },
  { id: 'start_time', header: 'Masuk', sortable: true, cell: (s) => <span className="tabular-nums">{s.start_time}</span> },
  { id: 'end_time', header: 'Pulang', sortable: true, cell: (s) => <span className="tabular-nums">{s.end_time}{s.end_time < s.start_time && <span className="ml-1 text-xs text-muted-foreground">(+1 hari)</span>}</span> },
  { id: 'work_days', header: 'Hari kerja', cell: (s) => <span className="sm:whitespace-nowrap">{workDaysLabel(s.work_days)}</span> },
  { id: 'employee_count', header: 'Karyawan', sortable: true, cell: (s) => <span className="tabular-nums text-muted-foreground">{s.employee_count}</span> },
]

/** `480` → `8 jam`, `288` → `4 jam 48 menit`; a length that is no whole minute is marked as rounded. */
function duration(minutes: number): string {
  const whole = Math.round(minutes); const rest = whole % 60
  return `${whole === minutes ? '' : 'Sekitar '}${Math.floor(whole / 60)} jam${rest ? ` ${rest} menit` : ''}`
}

/** One toggle per day of the week. The days come out in week order. */
function WorkDays({ value, onChange }: { value: string; onChange: (days: string) => void }) {
  return <div className="space-y-2">
    <p id="shift-days" className="text-sm leading-none font-medium">Hari kerja</p>
    <div role="group" aria-labelledby="shift-days" aria-describedby="shift-days-help" className="grid grid-cols-7 gap-1">
      {WEEKDAYS.map((day) => {
        const on = value.includes(day.value)
        return <Button key={day.value} type="button" variant={on ? 'default' : 'outline'} aria-pressed={on} aria-label={day.name} className="h-9 px-0"
          onClick={() => onChange(WEEKDAYS.map((other) => other.value).filter((other) => (other === day.value ? !on : value.includes(other))).join(''))}>{day.short}</Button>
      })}
    </div>
    <p id="shift-days-help" className="text-xs text-muted-foreground">{value ? 'Selain hari kerja, dan pada hari libur, karyawan tetap boleh absen dan seluruh jam kerjanya dihitung lembur.' : 'Pilih minimal satu hari.'}</p>
  </div>
}

function ShiftDialog({ shift, onClose, onDone }: { shift?: Shift; onClose: () => void; onDone: (message: string) => void }) {
  const [mode, setMode] = useState<'one' | 'set'>('one')
  const [start, setStart] = useState('07:00')
  const [quick, setQuick] = useState(3)
  /** A typed number of parts; it wins over the quick choice until it is cleared. */
  const [typed, setTyped] = useState('')
  const parts = typed === '' ? quick : Number(typed)
  /** Names the admin typed, by position; the others follow the hours. */
  const [names, setNames] = useState<Record<number, string>>({})
  const set = TIME.test(start) && isShiftSetParts(parts) ? shiftSet(start, parts).map((item, index) => ({ ...item, name: names[index] ?? item.name })) : null
  const isSet = mode === 'set'
  const [days, setDays] = useState(shift?.work_days ?? DEFAULT_WORK_DAYS)
  const today = utcToLocalInput(new Date().toISOString(), useSettings()?.timezone ?? 'Asia/Jakarta').slice(0, 10)
  /** New days on a shift people already work: they need a date to start from. */
  const daysChanged = shift !== undefined && shift.employee_count > 0 && days !== shift.work_days

  return <FormDialog title={shift ? `Ubah shift ${shift.name}` : 'Tambah shift'}
    description={isSet ? 'Membagi 24 jam menjadi beberapa shift yang sambung-menyambung. Setelah dibuat, setiap shift bisa diubah sendiri.' : 'Jam memakai zona waktu aplikasi. Jam pulang yang lebih awal dari jam masuk berarti shift berakhir keesokan harinya.'}
    submit={!isSet ? 'Simpan' : set ? `Buat ${parts} shift` : 'Buat shift'} busyLabel="Menyimpan…" canSubmit={days !== '' && (!isSet || set !== null)} onClose={onClose}
    onSubmit={async (data) => {
      if (isSet) {
        await request('/api/admin/shifts/set', 'POST', { start_time: start, names: set!.map((item) => item.name), work_days: days })
        return onDone(`${parts} shift ditambahkan.`)
      }
      const body = { name: data.get('name'), start_time: data.get('start_time'), end_time: data.get('end_time'), work_days: days, ...(daysChanged && { work_days_from: data.get('work_days_from') }) }
      await (shift ? request(`/api/admin/shifts/${shift.id}`, 'PUT', body) : request('/api/admin/shifts', 'POST', body))
      onDone(shift ? 'Shift diperbarui.' : 'Shift ditambahkan.')
    }}>
    {!shift && <Tabs value={mode} onValueChange={(value) => setMode(value as 'one' | 'set')}>
      <TabsList className="w-full"><TabsTrigger value="one">Satu shift</TabsTrigger><TabsTrigger value="set">Set 24 jam</TabsTrigger></TabsList>
    </Tabs>}
    {!isSet && <>
      <div className="space-y-2">
        <Label htmlFor="shift-name">Nama shift</Label>
        <Input id="shift-name" name="name" required maxLength={SHIFT_LIMITS.name} defaultValue={shift?.name} autoComplete="off" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2"><Label htmlFor="shift-start">Jam masuk</Label><Input id="shift-start" name="start_time" type="time" required defaultValue={shift?.start_time ?? '08:00'} /></div>
        <div className="space-y-2"><Label htmlFor="shift-end">Jam pulang</Label><Input id="shift-end" name="end_time" type="time" required defaultValue={shift?.end_time ?? '16:00'} /></div>
      </div>
    </>}
    {isSet && <>
      <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4">
        <div className="space-y-2"><Label htmlFor="set-start">Mulai</Label><Input id="set-start" type="time" required value={start} onChange={(event) => setStart(event.target.value)} /></div>
        <div className="space-y-2">
          <p id="set-parts" className="text-sm leading-none font-medium">Dibagi</p>
          <div role="group" aria-labelledby="set-parts" className="flex gap-2">
            {[2, 3].map((count) => <Button key={count} type="button" variant={typed === '' && count === quick ? 'default' : 'outline'} aria-pressed={typed === '' && count === quick} aria-label={`${count} shift`} className="h-9 w-12 px-0"
              onClick={() => { setQuick(count); setTyped(''); setNames({}) }}>{count}</Button>)}
            <Input type="number" inputMode="numeric" min={SHIFT_SET_PARTS.min} max={SHIFT_SET_PARTS.max} step={1} aria-label="Jumlah shift lainnya" placeholder="Lainnya" className="min-w-0 flex-1"
              value={typed} onChange={(event) => { setTyped(event.target.value); setNames({}) }} />
          </div>
        </div>
      </div>
      {set ? <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{duration(1440 / parts)} per shift. Nama bisa diubah.</p>
        {/* Many shifts scroll here, so the buttons below stay on the screen. The padding keeps the focus ring visible. */}
        <ul className="-m-1 max-h-[45vh] space-y-2 overflow-y-auto p-1">
          {set.map((item, index) => <li key={index} className="flex items-center gap-3">
            <Input aria-label={`Nama shift ${index + 1}`} required maxLength={SHIFT_LIMITS.name} autoComplete="off" className="min-w-0 flex-1" value={item.name} onChange={(event) => setNames({ ...names, [index]: event.target.value })} />
            <span className="w-40 shrink-0 text-sm tabular-nums">{item.start_time} – {item.end_time}{item.end_time < item.start_time && <span className="ml-1 text-xs text-muted-foreground">(+1 hari)</span>}</span>
          </li>)}
        </ul>
      </div> : <p className="text-sm text-muted-foreground">{isShiftSetParts(parts) ? 'Isi jam mulai untuk melihat pembagiannya.' : `Jumlah shift antara ${SHIFT_SET_PARTS.min} dan ${SHIFT_SET_PARTS.max}.`}</p>}
    </>}
    <WorkDays value={days} onChange={setDays} />
    {daysChanged && <div className="space-y-2">
      <Label htmlFor="shift-days-from">Hari kerja ini berlaku sejak</Label>
      <Input id="shift-days-from" name="work_days_from" type="date" required max={today} defaultValue={today} aria-describedby="shift-days-from-help" />
      <p id="shift-days-from-help" className="text-xs text-muted-foreground">Rekap sebelum tanggal ini tetap memakai hari kerja lama. Bila tanggalnya sudah lewat, tekan Hitung ulang di Rekap bulanan supaya telat dan lembur yang sudah tercatat ikut disesuaikan.</p>
    </div>}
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
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Shift</h1><p className="text-sm text-muted-foreground">Jam dan hari kerja yang dipakai untuk menentukan keterlambatan, hari libur, dan lembur. Karyawan tanpa shift tidak bisa absen.</p></div>
      <Button onClick={() => setDialog({ kind: 'form' })}><Plus />Tambah shift</Button>
    </div>

    <DataTable table={table} columns={columns} mobileCards rowKey={(s) => s.id} searchPlaceholder="Cari shift…" empty="Belum ada shift."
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
