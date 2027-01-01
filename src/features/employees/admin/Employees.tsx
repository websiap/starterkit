/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, MoreHorizontal, Pencil, Plus, ScanFace, UserCheck, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog, ResetPasswordDialog } from '@/features/auth/admin/UserDialogs'
import { EMPLOYEE_LIMITS, type Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import type { Location } from '@/features/locations/contract'
import type { Shift } from '@/features/shifts/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { date, request } from '@/ui/shared'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)
const NO_SHIFT = 'none'

type Dialog = { kind: 'form'; employee?: Employee } | { kind: 'password'; employee: Employee } | { kind: 'face'; employee: Employee }

const columns: Column<Employee>[] = [
  { id: 'name', header: 'Karyawan', sortable: true, cell: (e) => <span className="flex flex-col"><span className="font-medium">{e.name}</span><span className="text-xs text-muted-foreground">@{e.username}</span></span> },
  { id: 'position', header: 'Jabatan', sortable: true, cell: (e) => e.position || <span className="text-muted-foreground">–</span> },
  { id: 'shift', header: 'Shift', sortable: true, cell: (e) => e.shift_name ?? <Badge variant="destructive">Belum ada</Badge> },
  { id: 'locations', header: 'Lokasi', cell: (e) => e.location_ids.length ? <span className="tabular-nums">{e.location_ids.length} lokasi</span> : <Badge variant="destructive">Belum ada</Badge> },
  { id: 'face', header: 'Wajah', cell: (e) => e.face_enrolled ? <Badge variant="outline">Terdaftar</Badge> : <span className="text-muted-foreground">Belum</span> },
  { id: 'joined_on', header: 'Bergabung', sortable: true, cell: (e) => <span className="text-muted-foreground">{e.joined_on ? date.format(new Date(`${e.joined_on}T12:00:00`)) : '–'}</span> },
  { id: 'status', header: 'Status', sortable: true, cell: (e) => <span className="flex flex-wrap items-center gap-1.5">
    <Badge variant={e.active ? 'outline' : 'destructive'}>{e.active ? 'Aktif' : 'Nonaktif'}</Badge>
    {e.must_change_password && <Badge variant="secondary">Wajib ganti sandi</Badge>}
  </span> },
]

function EmployeeDialog({ employee, shifts, locations, onClose, onDone }: {
  employee?: Employee; shifts: Shift[]; locations: Location[]; onClose: () => void; onDone: (message: string) => void
}) {
  return <FormDialog title={employee ? `Ubah ${employee.name}` : 'Tambah karyawan'}
    description={employee ? 'Nama pengguna dan kata sandi tidak diubah di sini.' : 'Akun baru memakai kata sandi sementara yang wajib diganti saat masuk pertama kali.'}
    submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      const shift = String(data.get('shift'))
      const salary = String(data.get('base_salary') ?? '').trim()
      const profile = {
        name: data.get('name'), position: data.get('position'), phone: data.get('phone'), address: data.get('address'),
        joined_on: data.get('joined_on') || null,
        shift_id: shift === NO_SHIFT ? null : Number(shift),
        base_salary: salary === '' ? null : Number(salary),
        location_ids: data.getAll('location').map(Number),
      }
      if (employee) await request(`/api/admin/employees/${employee.id}`, 'PUT', profile)
      else await request('/api/admin/employees', 'POST', { username: data.get('username'), password: data.get('password'), ...profile })
      onDone(employee ? 'Data karyawan diperbarui.' : `Karyawan ${profile.name} ditambahkan.`)
    }}>
    <div className="grid max-h-[60vh] gap-4 overflow-y-auto px-1">
      {!employee && <>
        <div className="space-y-2">
          <Label htmlFor="emp-username">Nama pengguna</Label>
          <Input id="emp-username" name="username" required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" aria-describedby="emp-username-help" />
          <p id="emp-username-help" className="text-xs text-muted-foreground">Dipakai untuk masuk. 3–40 karakter: huruf kecil, angka, _ atau -.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="emp-password">Kata sandi sementara</Label>
          <Input id="emp-password" name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" aria-describedby="emp-password-help" />
          <p id="emp-password-help" className="text-xs text-muted-foreground">12–128 karakter.</p>
        </div>
      </>}
      <div className="space-y-2"><Label htmlFor="emp-name">Nama lengkap</Label><Input id="emp-name" name="name" required maxLength={EMPLOYEE_LIMITS.name} defaultValue={employee?.name} autoComplete="off" /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="emp-position">Jabatan</Label><Input id="emp-position" name="position" maxLength={EMPLOYEE_LIMITS.position} defaultValue={employee?.position} autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="emp-phone">Telepon</Label><Input id="emp-phone" name="phone" type="tel" maxLength={EMPLOYEE_LIMITS.phone} pattern="[0-9+()\- ]*" defaultValue={employee?.phone} autoComplete="off" /></div>
      </div>
      <div className="space-y-2"><Label htmlFor="emp-address">Alamat</Label><Textarea id="emp-address" name="address" rows={2} maxLength={EMPLOYEE_LIMITS.address} defaultValue={employee?.address} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="emp-joined">Tanggal bergabung</Label><Input id="emp-joined" name="joined_on" type="date" defaultValue={employee?.joined_on ?? ''} /></div>
        <div className="space-y-2"><Label htmlFor="emp-salary">Gaji pokok (Rp)</Label><Input id="emp-salary" name="base_salary" type="number" min={0} step={1} defaultValue={employee?.base_salary ?? ''} /></div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="emp-shift">Shift</Label>
        <Select name="shift" defaultValue={employee?.shift_id ? String(employee.shift_id) : NO_SHIFT}>
          <SelectTrigger id="emp-shift" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_SHIFT}>Belum ada (tidak bisa absen)</SelectItem>
            {shifts.map((shift) => <SelectItem key={shift.id} value={String(shift.id)}>{shift.name} ({shift.start_time}–{shift.end_time})</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Lokasi kerja</legend>
        {locations.length === 0
          ? <p className="text-sm text-muted-foreground">Belum ada lokasi. Tambahkan di halaman Lokasi, lalu tugaskan di sini.</p>
          : <div className="grid gap-1.5">{locations.map((location) => <label key={location.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="location" value={location.id} defaultChecked={employee?.location_ids.includes(location.id)} className="size-4 accent-primary" />
              {location.name}<span className="text-xs text-muted-foreground">radius {location.radius_m} m</span>
            </label>)}</div>}
      </fieldset>
    </div>
  </FormDialog>
}

export default function Employees() {
  const table = useDataTable<Employee>({ endpoint: '/api/admin/employees', facets: FACET_IDS, defaultSort: 'name' })
  // The dialog's pickers; the lists are capped at 100 rows by the list API.
  const shifts = useQuery<ListPage<Shift>>({ queryKey: ['/api/admin/shifts?size=100'] })
  const locations = useQuery<ListPage<Location>>({ queryKey: ['/api/admin/locations?size=100'] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const done = (message: string) => { toast.success(message); setDialog(null) }

  async function resetFace(employee: Employee) {
    try { await request(`/api/admin/face/${employee.user_id}`, 'DELETE'); toast.success(`Data wajah ${employee.name} dihapus. Mereka bisa mendaftar ulang.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mereset data wajah.') }
  }

  async function setActive(employee: Employee, active: boolean) {
    try { await request(`/api/admin/users/${employee.user_id}`, 'PUT', { active }); toast.success(active ? `${employee.name} diaktifkan kembali.` : `${employee.name} dinonaktifkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan perubahan.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Karyawan</h1><p className="text-sm text-muted-foreground">Akun karyawan, shift, dan lokasi kerja. Karyawan nonaktif tidak bisa masuk, riwayatnya tetap tersimpan.</p></div>
      <Button onClick={() => setDialog({ kind: 'form' })} disabled={!shifts.data || !locations.data}><Plus />Tambah karyawan</Button>
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} mobileCards rowKey={(e) => e.id} searchPlaceholder="Cari nama atau username…" empty="Belum ada karyawan."
      actions={(e) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${e.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel>{e.name}</DropdownMenuLabel>
          <DropdownMenuItem disabled={!shifts.data || !locations.data} onSelect={() => setDialog({ kind: 'form', employee: e })}><Pencil />Ubah data</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'password', employee: e })}><KeyRound />Reset kata sandi</DropdownMenuItem>
          <DropdownMenuItem disabled={!e.face_enrolled} onSelect={() => setDialog({ kind: 'face', employee: e })}><ScanFace />Reset data wajah</DropdownMenuItem>
          <DropdownMenuSeparator />
          {e.active
            ? <DropdownMenuItem onSelect={() => void setActive(e, false)}><UserX />Nonaktifkan</DropdownMenuItem>
            : <DropdownMenuItem onSelect={() => void setActive(e, true)}><UserCheck />Aktifkan kembali</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>} />

    {dialog?.kind === 'form' && shifts.data && locations.data && <EmployeeDialog employee={dialog.employee} shifts={shifts.data.items} locations={locations.data.items} onClose={() => setDialog(null)} onDone={done} />}
    <AlertDialog open={dialog?.kind === 'face'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reset data wajah {dialog?.kind === 'face' && dialog.employee.name}?</AlertDialogTitle>
          <AlertDialogDescription>Data wajah yang tersimpan dihapus. Selama verifikasi wajah diwajibkan, karyawan ini tidak bisa absen sampai mendaftarkan wajahnya lagi di menu Akun.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (dialog?.kind === 'face') void resetFace(dialog.employee) }}>Reset</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {dialog?.kind === 'password' && <ResetPasswordDialog user={{ id: dialog.employee.user_id, username: dialog.employee.username, role: dialog.employee.role }} onClose={() => setDialog(null)} onDone={done} />}
  </div>
}
