/** @jsxImportSource react */
import { useState } from 'react'
import { LocateFixed, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { MAX_ACCURACY_M } from '@/features/attendance/contract'
import { LOCATION_LIMITS, type Location } from '@/features/locations/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'

type Dialog = { kind: 'form'; location?: Location } | { kind: 'delete'; location: Location }

const columns: Column<Location>[] = [
  { id: 'name', header: 'Nama', sortable: true, cell: (l) => <span className="font-medium">{l.name}</span> },
  { id: 'coordinates', header: 'Koordinat', cell: (l) => <span className="tabular-nums text-muted-foreground">{l.latitude.toFixed(6)}, {l.longitude.toFixed(6)}</span> },
  { id: 'radius_m', header: 'Radius', sortable: true, cell: (l) => <span className="tabular-nums">{l.radius_m} m</span> },
  { id: 'employee_count', header: 'Karyawan', sortable: true, cell: (l) => <span className="tabular-nums text-muted-foreground">{l.employee_count}</span> },
]

function LocationDialog({ location, onClose, onDone }: { location?: Location; onClose: () => void; onDone: (message: string) => void }) {
  const [latitude, setLatitude] = useState(location ? String(location.latitude) : '')
  const [longitude, setLongitude] = useState(location ? String(location.longitude) : '')
  const [locating, setLocating] = useState(false)

  function useMyPosition() {
    if (!navigator.geolocation) { toast.error('Peramban ini tidak mendukung lokasi.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false)
        // A coarse fix (laptops, Wi-Fi or IP positioning) can be kilometers off: refuse it rather than save a wrong point.
        if (position.coords.accuracy > MAX_ACCURACY_M) { toast.error(`Lokasi perangkat ini kurang akurat (${Math.round(position.coords.accuracy)} m). Pakai ponsel dengan GPS di lokasi kerja, atau salin koordinat dari peta.`); return }
        setLatitude(position.coords.latitude.toFixed(6)); setLongitude(position.coords.longitude.toFixed(6))
        toast.success(`Koordinat terisi (akurasi ${Math.round(position.coords.accuracy)} m).`)
      },
      () => { toast.error('Tidak bisa membaca lokasi. Izinkan akses lokasi di peramban.'); setLocating(false) },
      { enableHighAccuracy: true, timeout: 15_000 },
    )
  }

  return <FormDialog title={location ? `Ubah lokasi ${location.name}` : 'Tambah lokasi kerja'} description="Karyawan hanya bisa absen di dalam radius dari titik ini."
    submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      const body = { name: data.get('name'), latitude: Number(latitude), longitude: Number(longitude), radius_m: Number(data.get('radius_m')) }
      await (location ? request(`/api/admin/locations/${location.id}`, 'PUT', body) : request('/api/admin/locations', 'POST', body))
      onDone(location ? 'Lokasi diperbarui.' : 'Lokasi ditambahkan.')
    }}>
    <div className="space-y-2">
      <Label htmlFor="location-name">Nama lokasi</Label>
      <Input id="location-name" name="name" required maxLength={LOCATION_LIMITS.name} defaultValue={location?.name} autoComplete="off" />
    </div>
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2"><Label htmlFor="location-lat">Latitude</Label><Input id="location-lat" type="number" step="any" min={-90} max={90} required value={latitude} onChange={(e) => setLatitude(e.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor="location-lng">Longitude</Label><Input id="location-lng" type="number" step="any" min={-180} max={180} required value={longitude} onChange={(e) => setLongitude(e.target.value)} /></div>
    </div>
    <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={locating} onClick={useMyPosition}><LocateFixed />{locating ? 'Membaca lokasi…' : 'Pakai lokasi saya sekarang'}</Button>
    <div className="space-y-2">
      <Label htmlFor="location-radius">Radius (meter)</Label>
      <Input id="location-radius" name="radius_m" type="number" step={1} min={LOCATION_LIMITS.radiusMin} max={LOCATION_LIMITS.radiusMax} required defaultValue={location?.radius_m ?? 100} aria-describedby="location-radius-help" />
      <p id="location-radius-help" className="text-xs text-muted-foreground">{LOCATION_LIMITS.radiusMin}–{LOCATION_LIMITS.radiusMax} m. GPS di dalam gedung sering meleset belasan meter, jadi jangan terlalu kecil.</p>
    </div>
  </FormDialog>
}

export default function Locations() {
  const table = useDataTable<Location>({ endpoint: '/api/admin/locations', defaultSort: 'name' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const done = (message: string) => { toast.success(message); setDialog(null) }

  async function remove(location: Location) {
    try { await request(`/api/admin/locations/${location.id}`, 'DELETE'); toast.success('Lokasi dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus lokasi.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Lokasi kerja</h1><p className="text-sm text-muted-foreground">Titik dan radius tempat karyawan boleh absen. Tugaskan lokasi ke karyawan di halaman Karyawan.</p></div>
      <Button onClick={() => setDialog({ kind: 'form' })}><Plus />Tambah lokasi</Button>
    </div>

    <DataTable table={table} columns={columns} mobileCards rowKey={(l) => l.id} searchPlaceholder="Cari lokasi…" empty="Belum ada lokasi kerja."
      actions={(l) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${l.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'form', location: l })}><Pencil />Ubah</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: 'delete', location: l })}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />

    {dialog?.kind === 'form' && <LocationDialog location={dialog.location} onClose={() => setDialog(null)} onDone={done} />}
    <AlertDialog open={dialog?.kind === 'delete'} onOpenChange={(open) => { if (!open) setDialog(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus lokasi {dialog?.kind === 'delete' && dialog.location.name}?</AlertDialogTitle>
          <AlertDialogDescription>{dialog?.kind === 'delete' && dialog.location.employee_count > 0
            ? `Lokasi ini dilepas dari ${dialog.location.employee_count} karyawan. Karyawan yang tidak punya lokasi lain tidak bisa absen. `
            : ''}Lokasi yang sudah dihapus tidak bisa dikembalikan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (dialog?.kind === 'delete') void remove(dialog.location) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
