/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from '../app/toast'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import { FormError, message } from '../app/parts'
import { checkSchedule, type Slot } from '../contract'

export default function Schedule() {
  const { data, error } = useQuery<{ slots: Slot[] }>({ queryKey: ['/api/admin/posjaga/schedule'] })
  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Jadwal shift" description="Petugas memilih salah satu saat mulai jaga. Perubahan tidak mengubah laporan yang sudah ada atau shift yang sedang berjalan." />
    {data ? <Form key={JSON.stringify(data.slots)} saved={data.slots} /> : error ? <FormError>{error.message}</FormError> : <Skeleton className="h-64 w-full" />}
  </div>
}

function Form({ saved }: { saved: Slot[] }) {
  const [slots, setSlots] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(slots) !== JSON.stringify(saved)
  useUnsaved(dirty, busy)
  const set = (index: number, patch: Partial<Slot>) => setSlots(slots.map((slot, at) => (at === index ? { ...slot, ...patch } : slot)))
  async function save(event: FormEvent) {
    event.preventDefault()
    const checked = checkSchedule(slots)
    if (typeof checked === 'string') return setError(checked)
    setError('')
    setBusy(true)
    try { await request('/api/admin/posjaga/schedule', 'PUT', { slots: checked }); setSlots(checked); toast.success('Jadwal tersimpan') } catch (reason) { setError(message(reason)) }
    setBusy(false)
  }
  return <form onSubmit={save} className="space-y-4">
    <FormError>{error}</FormError>
    <ul className="space-y-3">{slots.map((slot, index) => <li key={slot.id} className="grid grid-cols-2 items-end gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_8rem_8rem_auto]">
      <div className="col-span-2 space-y-2 sm:col-span-1"><Label htmlFor={`name-${slot.id}`}>Nama</Label><Input id={`name-${slot.id}`} required maxLength={30} disabled={busy} value={slot.name} onChange={(event) => set(index, { name: event.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor={`starts-${slot.id}`}>Mulai</Label><Input id={`starts-${slot.id}`} type="time" required disabled={busy} value={slot.starts} onChange={(event) => set(index, { starts: event.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor={`ends-${slot.id}`}>Selesai</Label><Input id={`ends-${slot.id}`} type="time" required disabled={busy} value={slot.ends} onChange={(event) => set(index, { ends: event.target.value })} /></div>
      <Button type="button" variant="ghost" size="icon" aria-label={`Hapus shift ${slot.name}`} disabled={busy || slots.length === 1} onClick={() => setSlots(slots.filter((_, at) => at !== index))}><Trash2 /></Button>
    </li>)}</ul>
    <div className="flex flex-wrap justify-between gap-2">
      <Button type="button" variant="outline" disabled={busy || slots.length >= 6} onClick={() => setSlots([...slots, { id: crypto.randomUUID().slice(0, 8), name: '', starts: slots.at(-1)!.ends, ends: slots[0]!.starts }])}><Plus />Tambah shift</Button>
      <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan jadwal'}</Button>
    </div>
  </form>
}
