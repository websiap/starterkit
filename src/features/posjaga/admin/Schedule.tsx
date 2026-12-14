/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from '../app/toast'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import { duration } from '../app/format'
import { Choice, FormError, message } from '../app/parts'
import { MAX_SPLIT, checkSchedule, connect, splitDay, toMinutes, type Slot } from '../contract'

export default function Schedule() {
  const { data, error } = useQuery<{ slots: Slot[] }>({ queryKey: ['/api/admin/posjaga/schedule'] })
  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Jadwal shift" description="Petugas memilih salah satu saat mulai jaga. Perubahan tidak mengubah laporan yang sudah ada atau shift yang sedang berjalan." />
    {data ? <Form key={JSON.stringify(data.slots)} saved={data.slots} /> : error ? <FormError>{error.message}</FormError> : <Skeleton className="h-64 w-full" />}
  </div>
}

const hours = (slot: Slot) => (slot.starts === slot.ends ? '24 jam' : duration(((toMinutes(slot.ends) - toMinutes(slot.starts) + 1440) % 1440) * 60))
const COUNTS = Array.from({ length: MAX_SPLIT }, (_, index) => ({ value: String(index + 1), label: `${index + 1} shift` }))

function Form({ saved }: { saved: Slot[] }) {
  // Schedules saved before slots had to follow each other are joined here; saving stores that.
  const [slots, setSlots] = useState(() => connect(saved))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(slots) !== JSON.stringify(saved)
  useUnsaved(dirty, busy)
  const show = (next: Slot[]) => { setError(''); setSlots(next) }
  // Rows keep their place while a time is typed ("1" of "15" is 01:00 for a moment); saving puts them in order.
  const set = (index: number, patch: Partial<Slot>) => show(connect(slots.map((slot, at) => (at === index ? { ...slot, ...patch } : slot))))
  async function save(event: FormEvent) {
    event.preventDefault()
    const checked = checkSchedule(slots)
    if (typeof checked === 'string') return setError(checked)
    setError('')
    setBusy(true)
    try { await request('/api/admin/posjaga/schedule', 'PUT', { slots: checked }); setSlots(checked); toast.success('Jadwal tersimpan') } catch (reason) { setError(message(reason)) }
    setBusy(false)
  }
  return <form onSubmit={save} className="space-y-6">
    <section aria-labelledby="split" className="space-y-4 rounded-xl border p-4">
      <div><h2 id="split" className="font-semibold">Bagi hari otomatis</h2><p className="text-sm text-muted-foreground">Pilih jumlah shift dan jam mulai. Nama dan jam di bawah terisi sendiri, sama panjang, dan menyambung 24 jam.</p></div>
      <Choice label="Jumlah shift dalam sehari" value={String(slots.length)} options={COUNTS} disabled={busy} onChange={(count) => show(splitDay(Number(count), slots[0]!.starts))} />
      <div className="space-y-2"><Label htmlFor="first-start">Shift pertama mulai jam</Label><Input id="first-start" type="time" className="w-36" disabled={busy} value={slots[0]!.starts}
        onChange={(event) => { if (event.target.value) show(splitDay(Math.min(slots.length, MAX_SPLIT), event.target.value)) }} /></div>
    </section>
    <section aria-labelledby="slots" className="space-y-3">
      <div><h2 id="slots" className="font-semibold">Hasil pembagian</h2><p className="text-sm text-muted-foreground">Kalau panjang shift tidak sama, ubah jam mulainya. Jam selesai shift sebelumnya ikut menyesuaikan.</p></div>
      <ul className="divide-y rounded-xl border">{slots.map((slot, index) => <li key={slot.id} className="grid grid-cols-2 items-end gap-3 p-4 sm:grid-cols-[1fr_9rem_10rem]">
        <div className="col-span-2 space-y-2 sm:col-span-1"><Label htmlFor={`name-${slot.id}`}>Nama</Label><Input id={`name-${slot.id}`} required maxLength={30} disabled={busy} value={slot.name} onChange={(event) => set(index, { name: event.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor={`starts-${slot.id}`}>Mulai</Label><Input id={`starts-${slot.id}`} type="time" required disabled={busy} value={slot.starts} onChange={(event) => { if (event.target.value) set(index, { starts: event.target.value }) }} /></div>
        <p className="pb-2 text-sm tabular-nums">sampai {slot.ends} <span className="text-muted-foreground">({hours(slot)})</span></p>
      </li>)}</ul>
    </section>
    <FormError>{error}</FormError>
    <div className="flex justify-end gap-2">
      {dirty && <Button type="button" variant="outline" disabled={busy} onClick={() => show(connect(saved))}>Batalkan</Button>}
      <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan jadwal'}</Button>
    </div>
  </form>
}
