/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CAR_LIMITS, FEATURES, FUELS, type Booking, type Car, type CarInput, type Fuel } from '@/features/armada/contract'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { AreaLink } from '../app/AreaLink'
import { BookingStatus } from '../app/BookingStatus'
import { useOffice } from '../app/office'

type Form = Omit<CarInput, 'seats'> & { seats: string }
const NONE = 'none'
const formOf = (car: Car | null): Form => car
  ? { name: car.name, plate: car.plate, seats: String(car.seats), fuel: car.fuel, features: car.features, notes: car.notes, available: car.available }
  : { name: '', plate: '', seats: '', fuel: null, features: [], notes: '', available: true }

export function CarSheet({ car, onClose }: { car: Car | null; onClose: () => void }) {
  const [initial] = useState(() => formOf(car))
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }))

  async function save() {
    setBusy(true)
    try {
      await request(car ? `/api/admin/armada/cars/${car.id}` : '/api/admin/armada/cars', car ? 'PUT' : 'POST', { ...form, seats: Number(form.seats) })
      toast.success(car ? 'Mobil disimpan.' : 'Mobil ditambahkan.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={car ? 'Ubah mobil' : 'Tambah mobil'} busy={busy}
    dirty={JSON.stringify(form) !== JSON.stringify(initial)} onSubmit={() => void save()}>
    <div className="space-y-2"><Label htmlFor="car-name">Nama</Label>
      <Input id="car-name" required maxLength={CAR_LIMITS.name} placeholder="Contoh: Avanza putih" value={form.name} onChange={(event) => set({ name: event.target.value })} /></div>
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="car-plate">Nomor polisi</Label>
        <Input id="car-plate" required maxLength={CAR_LIMITS.plate} autoCapitalize="characters" placeholder="B 1234 XY" value={form.plate} onChange={(event) => set({ plate: event.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor="car-seats">Jumlah kursi</Label>
        <Input id="car-seats" type="number" inputMode="numeric" required min={1} max={CAR_LIMITS.seats} value={form.seats} onChange={(event) => set({ seats: event.target.value })} /></div>
    </div>
    <div className="space-y-2"><Label htmlFor="car-fuel">Bahan bakar</Label>
      <Select value={form.fuel ?? NONE} onValueChange={(value) => set({ fuel: value === NONE ? null : value as Fuel })}>
        <SelectTrigger id="car-fuel" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={NONE}>Tidak diisi</SelectItem>{FUELS.map((fuel) => <SelectItem key={fuel.value} value={fuel.value}>{fuel.label}</SelectItem>)}</SelectContent>
      </Select></div>
    <fieldset className="space-y-3"><legend className="text-sm font-medium">Fitur</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-3">{FEATURES.map((feature) => <Label key={feature} className="font-normal">
        <Checkbox checked={form.features.includes(feature)} onCheckedChange={(checked) => set({ features: FEATURES.filter((item) => item === feature ? checked === true : form.features.includes(item)) })} />{feature}
      </Label>)}</div></fieldset>
    <div className="space-y-2"><Label htmlFor="car-notes">Catatan</Label>
      <Textarea id="car-notes" rows={3} maxLength={CAR_LIMITS.notes} aria-describedby="car-notes-help" value={form.notes} onChange={(event) => set({ notes: event.target.value })} />
      <p id="car-notes-help" className="text-sm text-muted-foreground">Tampil saat pegawai memilih mobil ini.</p></div>
    <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
      <div className="space-y-1"><Label htmlFor="car-available">Tersedia</Label>
        <p className="text-sm text-muted-foreground">Matikan jika mobil tidak bisa dipesan, misalnya sedang di bengkel.</p></div>
      <Switch id="car-available" checked={form.available} onCheckedChange={(available) => set({ available })} />
    </div>
    {car && !form.available && <OpenBookings carId={car.id} />}
    {car && <AreaLink to={`/app/semua-pesanan?tab=all&car=${car.id}`} className="inline-block text-sm text-primary hover:underline">Lihat semua pesanan mobil ini</AreaLink>}
  </FormSheet>
}

/** What a car still has to do when it is marked unavailable: its bookings stay, the admin decides about each (SPEC 8). */
function OpenBookings({ carId }: { carId: number }) {
  const office = useOffice()
  const { data } = useQuery<{ items: Booking[] }>({ queryKey: [`/api/admin/armada/cars/${carId}/bookings`] })
  if (!data?.items.length) return null
  return <div role="note" className="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">
    <p className="font-medium">Mobil ini masih punya {data.items.length} pesanan</p>
    <p>Pesanan itu tidak ikut batal. Buka satu per satu untuk membatalkan atau memindahkannya.</p>
    <ul className="space-y-3">{data.items.map((booking) => <li key={booking.id} className="space-y-1">
      <AreaLink to={`/app/semua-pesanan/${booking.id}`} className="font-medium text-primary hover:underline">{office.range(booking.starts_at, booking.ends_at)}</AreaLink>
      <p>{booking.booker.name}</p><BookingStatus booking={booking} />
    </li>)}</ul>
  </div>
}
