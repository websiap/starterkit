/** @jsxImportSource react */
import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { BOOKING_LIMITS, fuelLabel, PURPOSES, purposeLabel, type BookingDetail, type Car, type Purpose } from '@/features/armada/contract'
import { phoneText } from '@/features/armada/phone'
import { addWall, dayOf, durationText, HOUR, instantOf, nextHour, rangeText } from '@/features/armada/time'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { NumberInput } from '@/ui/NumberInput'
import { PageHeader } from '@/ui/page'
import { queryClient, request, RequestError, useUnsaved, type Workspace } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { AreaLink } from './AreaLink'
import { useOffice } from './office'

const LENGTHS = [1, 3, 6, 12, 24, 48, 72].map((hours) => hours * HOUR)
const STEPS = ['Waktu', 'Mobil', 'Rincian']
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Gagal memuat. Coba lagi.'

/** Days and times are kept apart, as typed; `length` is what a duration button set, null when the end was typed. */
type Form = {
  startDay: string; startTime: string; endDay: string; endTime: string; length: number | null
  carId: number | null; purpose: Purpose | null; destination: string; distance: number | null
}

export default function Book() {
  const [params] = useSearchParams()
  const again = params.get('ulang')
  const { data, error } = useQuery<BookingDetail>({ queryKey: [`/api/armada/bookings/${again}`], enabled: again !== null, refetchOnWindowFocus: false })
  if (again !== null && error) return <div className="space-y-6"><PageHeader title="Pesan Mobil" /><Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert></div>
  if (again !== null && !data) return <Skeleton className="h-64 w-full" />
  return <BookForm key={again} again={data ?? null} />
}

function BookForm({ again }: { again: BookingDetail | null }) {
  const { user } = useOutletContext<Workspace>()
  const office = useOffice()
  const navigate = useNavigate()
  const [form, setForm] = useState((): Form => {
    if (again) return {
      startDay: '', startTime: '', endDay: '', endTime: '', length: Date.parse(again.ends_at) - Date.parse(again.starts_at),
      carId: again.car.id, purpose: again.purpose, destination: again.destination, distance: again.distance_km,
    }
    const start = nextHour(Date.now(), office.zone), end = addWall(start, 3 * HOUR)
    return {
      startDay: start.slice(0, 10), startTime: start.slice(11), endDay: end.slice(0, 10), endTime: end.slice(11), length: 3 * HOUR,
      carId: null, purpose: null, destination: '', distance: null,
    }
  })
  const [booker, setBooker] = useState<ComboboxOption | null>(() => again && !again.own ? { value: String(again.booker.id), label: again.booker.name } : { value: String(user.id), label: user.display_name || user.username })
  const [step, setStep] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [badDistance, setBadDistance] = useState(false)
  const [busy, setBusy] = useState(false)
  const bypass = useUnsaved(form.destination !== (again?.destination ?? ''), busy)

  const start = `${form.startDay}T${form.startTime}`, end = `${form.endDay}T${form.endTime}`
  const from = instantOf(start, office.zone), to = instantOf(end, office.zone)
  const cars = useQuery<{ cars: Car[] }>({ queryKey: [`/api/armada/free-cars?${new URLSearchParams({ start, end })}`], enabled: step > 0, retry: false })
  // A car that is no longer free for the chosen time is simply not chosen any more.
  const car = cars.data?.cars.find((item) => item.id === form.carId) ?? null

  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }))
  /** A new start, or a new length, moves the end along; an end typed by hand stays where it is. */
  const setStart = (patch: Partial<Form>) => setForm((current) => {
    const next = { ...current, ...patch }
    if (next.length === null || !next.startDay || !next.startTime) return next
    const moved = addWall(`${next.startDay}T${next.startTime}`, next.length)
    return { ...next, endDay: moved.slice(0, 10), endTime: moved.slice(11) }
  })
  const go = (next: number, message: string | null = null) => { setStep(next); setProblem(message); window.scrollTo({ top: 0 }) }

  async function next(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (step === 1) return car ? go(2) : setProblem('Pilih satu mobil.')
    setBusy(true)
    try { await (step === 0 ? findCars() : save()) } finally { setBusy(false) }
  }

  /** The server knows every rule about times; asking it for the cars also checks them. */
  async function findCars() {
    try {
      await queryClient.fetchQuery({ queryKey: [`/api/armada/free-cars?${new URLSearchParams({ start, end })}`], staleTime: 0 })
      go(1)
    } catch (error) { setProblem(messageOf(error)) }
  }

  async function save() {
    if (!car) return go(1, 'Mobil yang dipilih baru saja dipesan orang lain. Pilih mobil atau waktu lain.')
    if (!form.purpose) return setProblem('Pilih Dinas atau Pribadi.')
    if (!booker) return setProblem('Pilih pemesan.')
    if (badDistance) return setProblem('Perkiraan jarak harus 1 sampai 10.000 km.')
    try {
      const saved = await request<BookingDetail>('/api/armada/bookings', 'POST', {
        car_id: car.id, start, end, purpose: form.purpose, destination: form.destination, distance_km: form.distance, user_id: Number(booker.value),
      })
      toast.success('Pesanan dikirim. Menunggu persetujuan admin.')
      bypass.current = true
      navigate(`/app/pesanan/${saved.id}`)
    } catch (error) {
      const message = messageOf(error)
      // Taken or switched off meanwhile: back to the cars, with a fresh list and everything typed kept.
      if (error instanceof RequestError && error.status === 409 && message.startsWith('Mobil')) { await cars.refetch(); go(1, message) }
      else setProblem(message)
    }
  }

  return <div className="mx-auto max-w-2xl space-y-6">
    <PageHeader title={again ? 'Pesan Ulang' : 'Pesan Mobil'} description={`Semua jam memakai waktu kantor (${office.short}).`} />
    <ol className="flex gap-2 text-sm" aria-label="Langkah">{STEPS.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined}
      className={cn('flex flex-1 items-center gap-2 border-t-2 pt-2', index <= step ? 'border-primary' : 'text-muted-foreground', index === step && 'font-medium')}>
      {index < step ? <Check className="size-4 text-primary" /> : <span>{index + 1}.</span>}{label}
    </li>)}</ol>
    {step > 0 && from !== null && to !== null && <p className="text-sm text-muted-foreground">
      {rangeText(from, to, office.zone)} {office.short} ({durationText(to - from)}){step > 1 && car && <> · {car.name}, {car.plate}</>}
    </p>}
    {problem && <Alert variant="destructive" role="alert"><AlertDescription>{problem}</AlertDescription></Alert>}

    <form onSubmit={(event) => void next(event)} className="space-y-6">
      {step === 0 && <>
        <div className="space-y-2"><p id="lengths" className="text-sm font-medium">Lama pemakaian</p>
          <div role="group" aria-labelledby="lengths" className="flex flex-wrap gap-2">
            {LENGTHS.map((length) => <Choice key={length} on={form.length === length} onClick={() => setStart({ length })}>{durationText(length)}</Choice>)}
            <Choice on={form.length === null || !LENGTHS.includes(form.length)} onClick={() => { set({ length: null }); document.getElementById('end-day')?.focus() }}>Lainnya</Choice>
          </div></div>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Mulai</legend>
          <div className="grid grid-cols-2 gap-3">
            <Input id="start-day" type="date" required aria-label="Tanggal mulai" min={dayOf(Date.now(), office.zone)} value={form.startDay} onChange={(event) => setStart({ startDay: event.target.value })} />
            <Input id="start-time" type="time" required aria-label="Jam mulai" value={form.startTime} onChange={(event) => setStart({ startTime: event.target.value })} />
          </div></fieldset>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Selesai</legend>
          <div className="grid grid-cols-2 gap-3">
            <Input id="end-day" type="date" required aria-label="Tanggal selesai" min={form.startDay || undefined} value={form.endDay} onChange={(event) => set({ endDay: event.target.value, length: null })} />
            <Input id="end-time" type="time" required aria-label="Jam selesai" value={form.endTime} onChange={(event) => set({ endTime: event.target.value, length: null })} />
          </div></fieldset>
      </>}

      {step === 1 && (cars.isPending ? <Skeleton className="h-40 w-full" />
        : cars.error ? <Alert variant="destructive" role="alert"><AlertDescription>{cars.error.message}</AlertDescription></Alert>
        : cars.data!.cars.length === 0 ? <Card><CardContent className="space-y-4 text-center"><p>Tidak ada mobil yang kosong pada waktu itu.</p><Button type="button" variant="outline" onClick={() => go(0)}>Ganti waktu</Button></CardContent></Card>
        : <fieldset className="space-y-3"><legend className="mb-3 text-sm font-medium">Mobil yang kosong</legend>
          {cars.data!.cars.map((item) => <PickCard key={item.id} name="car" checked={car?.id === item.id} onPick={() => { set({ carId: item.id }); setProblem(null) }}>
            <span className="font-medium">{item.name}</span> <span className="text-muted-foreground">{item.plate}</span>
            <span className="block text-sm text-muted-foreground">{[`${item.seats} kursi`, fuelLabel(item.fuel), ...item.features].filter(Boolean).join(' · ')}</span>
            {item.notes && <span className="mt-1 block text-sm break-words whitespace-pre-line">{item.notes}</span>}
          </PickCard>)}
        </fieldset>)}

      {step === 2 && <>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Keperluan</legend>
          <div className="grid grid-cols-2 gap-3">{PURPOSES.map(({ value }) => <PickCard key={value} name="purpose" checked={form.purpose === value} onPick={() => set({ purpose: value })}><span className="font-medium">{purposeLabel(value)}</span></PickCard>)}</div></fieldset>
        <div className="space-y-2"><Label htmlFor="destination">Tujuan</Label>
          <Textarea id="destination" required rows={2} maxLength={BOOKING_LIMITS.destination} placeholder="Contoh: Rapat di kantor cabang Bandung" value={form.destination} onChange={(event) => set({ destination: event.target.value })} />
          <p className="text-sm text-muted-foreground">Hanya Anda dan admin yang melihat tujuan.</p></div>
        <div className="space-y-2"><Label htmlFor="distance">Perkiraan jarak pulang pergi (boleh kosong)</Label>
          <NumberInput id="distance" suffix="km" min={1} max={BOOKING_LIMITS.distance} value={form.distance} onChange={(distance) => set({ distance })} onError={(error) => setBadDistance(error !== null)} className="max-w-48" /></div>
        {user.role === 'admin' && <div className="space-y-2"><Label htmlFor="booker">Pemesan</Label>
          <Combobox id="booker" value={booker} onChange={setBooker} search={findPeople} emptyText="Tidak ada pegawai yang cocok." /></div>}
      </>}

      <div className="flex justify-between gap-3">
        {step > 0 ? <Button type="button" variant="outline" disabled={busy} onClick={() => go(step - 1)}><ArrowLeft />Kembali</Button> : <Button type="button" variant="ghost" asChild><AreaLink to="/app">Batal</AreaLink></Button>}
        {!(step === 1 && cars.data?.cars.length === 0) && <Button type="submit" disabled={busy}>{step === 0 ? 'Cari mobil' : step === 1 ? 'Lanjut' : 'Kirim pesanan'}{step < 2 && <ArrowRight />}</Button>}
      </div>
    </form>
  </div>
}

/** Active accounts, for an admin who books for somebody else. */
const findPeople = async (query: string): Promise<ComboboxOption[]> => {
  const page = await request<ListPage<AuthUser>>(`/api/admin/armada/users?${new URLSearchParams({ q: query, status: 'active', sort: 'username' })}`)
  return page.items.map((person) => ({ value: String(person.id), label: person.display_name || phoneText(person.username), description: phoneText(person.username) }))
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <Button type="button" variant={on ? 'default' : 'outline'} aria-pressed={on} onClick={onClick}>{children}</Button>
}

/** A radio button as big as its card. */
function PickCard({ name, checked, onPick, children }: { name: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return <label className={cn('flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-4 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50', checked ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
    <input type="radio" name={name} checked={checked} onChange={onPick} className="mt-1 size-4 accent-primary" />
    <span className="min-w-0 flex-1">{children}</span>
  </label>
}
