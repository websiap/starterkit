/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { BOOKING_LIMITS, PURPOSES, type BookingDetail, type Car, type Purpose } from '@/features/armada/contract'
import { wallOf } from '@/features/armada/time'
import type { ListPage } from '@/features/list/contract'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { request } from '@/ui/shared'
import { useOffice } from './office'

/** An admin moves a booking or corrects its details. Once it is under way its car and start are fixed (SPEC 6). */
export function ChangeSheet({ booking, onClose }: { booking: BookingDetail; onClose: () => void }) {
  const office = useOffice()
  const [initial] = useState(() => {
    const start = wallOf(Date.parse(booking.starts_at), office.zone), end = wallOf(Date.parse(booking.ends_at), office.zone)
    return { car: String(booking.car.id), startDay: start.slice(0, 10), startTime: start.slice(11), endDay: end.slice(0, 10), endTime: end.slice(11), purpose: booking.purpose, destination: booking.destination, distance: booking.distance_km }
  })
  const [form, setForm] = useState(initial)
  const [badDistance, setBadDistance] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }))
  const { data } = useQuery<ListPage<Car>>({ queryKey: ['/api/admin/armada/cars?size=100&available=yes'] })
  const cars = [booking.car, ...(data?.items ?? []).filter((car) => car.id !== booking.car.id)]
  const fixed = booking.mark === 'running'

  async function save() {
    if (badDistance) return toast.error('Perkiraan jarak harus 1 sampai 10.000 km.')
    setBusy(true)
    try {
      await request(`/api/admin/armada/bookings/${booking.id}`, 'PUT', {
        car_id: Number(form.car), start: `${form.startDay}T${form.startTime}`, end: `${form.endDay}T${form.endTime}`,
        purpose: form.purpose, destination: form.destination, distance_km: form.distance,
      })
      toast.success('Pesanan diubah.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title="Ubah pesanan" busy={busy} dirty={JSON.stringify(form) !== JSON.stringify(initial)} onSubmit={() => void save()}
    description={fixed ? 'Pesanan sudah dimulai. Hanya waktu selesai dan rincian yang bisa diubah.' : `Pemesan: ${booking.booker.name}. Jam memakai waktu kantor (${office.short}).`}>
    <div className="space-y-2"><Label htmlFor="change-car">Mobil</Label>
      <Select value={form.car} onValueChange={(car) => set({ car })} disabled={fixed}>
        <SelectTrigger id="change-car" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{cars.map((car) => <SelectItem key={car.id} value={String(car.id)}>{car.name}, {car.plate}</SelectItem>)}</SelectContent>
      </Select></div>
    <fieldset disabled={fixed}><legend className="mb-2 text-sm font-medium">Mulai</legend><div className="grid grid-cols-2 gap-3">
      <Input type="date" required aria-label="Tanggal mulai" value={form.startDay} onChange={(event) => set({ startDay: event.target.value })} />
      <Input type="time" required aria-label="Jam mulai" value={form.startTime} onChange={(event) => set({ startTime: event.target.value })} />
    </div></fieldset>
    <fieldset><legend className="mb-2 text-sm font-medium">Selesai</legend><div className="grid grid-cols-2 gap-3">
      <Input type="date" required aria-label="Tanggal selesai" value={form.endDay} onChange={(event) => set({ endDay: event.target.value })} />
      <Input type="time" required aria-label="Jam selesai" value={form.endTime} onChange={(event) => set({ endTime: event.target.value })} />
    </div></fieldset>
    <div className="space-y-2"><Label htmlFor="change-purpose">Keperluan</Label>
      <Select value={form.purpose} onValueChange={(purpose) => set({ purpose: purpose as Purpose })}>
        <SelectTrigger id="change-purpose" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{PURPOSES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
      </Select></div>
    <div className="space-y-2"><Label htmlFor="change-destination">Tujuan</Label>
      <Textarea id="change-destination" required rows={2} maxLength={BOOKING_LIMITS.destination} value={form.destination} onChange={(event) => set({ destination: event.target.value })} /></div>
    <div className="space-y-2"><Label htmlFor="change-distance">Perkiraan jarak pulang pergi (boleh kosong)</Label>
      <NumberInput id="change-distance" suffix="km" min={1} max={BOOKING_LIMITS.distance} value={form.distance} onChange={(distance) => set({ distance })} onError={(error) => setBadDistance(error !== null)} className="max-w-48" /></div>
  </FormSheet>
}
