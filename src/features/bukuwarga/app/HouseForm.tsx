/** @jsxImportSource react */
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import type { HouseDetail, HouseStatus, Resident } from '../contract'
import { ErrorBox, Field } from './bits'

const empty = (today: string) => ({ number: '', rt: '', headName: '', phone: '', status: 'dihuni' as HouseStatus, billedFrom: today.slice(0, 7), residents: [] as Resident[] })

/** Adds a house, or edits `house`. Mount it only while open. */
export function HouseForm({ house, today, onClose, onSaved }: { house?: HouseDetail; today: string; onClose: () => void; onSaved?: (house: HouseDetail) => void }) {
  const [initial] = useState(() => house ? { number: house.number, rt: house.rt, headName: house.headName, phone: house.phone, status: house.status, billedFrom: house.billedFrom, residents: house.residents } : empty(today))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch })
  const resident = (index: number, patch: Partial<Resident>) => set({ residents: form.residents.map((r, i) => i === index ? { ...r, ...patch } : r) })

  async function save() {
    setBusy(true); setError(''); setErrors({})
    try {
      let saved = await request<HouseDetail>(house ? `/api/bukuwarga/houses/${house.id}` : '/api/bukuwarga/houses', house ? 'PUT' : 'POST', form)
      if (!house && form.residents.length) saved = await request<HouseDetail>(`/api/bukuwarga/houses/${saved.id}`, 'PUT', form)
      toast.success(`Rumah ${saved.number} disimpan.`)
      onSaved?.(saved); onClose()
    } catch (problem) {
      const fields = problem instanceof RequestError ? (problem.data as { errors?: Record<string, string> }).errors : undefined
      if (fields) setErrors(fields); else setError((problem as Error).message)
    } finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={house ? `Ubah rumah ${house.number}` : 'Tambah rumah'} dirty={JSON.stringify(form) !== JSON.stringify(initial)} busy={busy} onSubmit={() => void save()}>
    <ErrorBox message={error} />
    <div className="grid grid-cols-2 gap-4">
      <Field label="Nomor rumah" htmlFor="number" error={errors.number}><Input id="number" required maxLength={20} placeholder="A-12" value={form.number} onChange={e => set({ number: e.target.value })} /></Field>
      <Field label="RT" htmlFor="rt" error={errors.rt} hint="Boleh kosong."><Input id="rt" maxLength={10} value={form.rt} onChange={e => set({ rt: e.target.value })} /></Field>
    </div>
    <Field label="Kepala rumah" htmlFor="head" error={errors.headName}><Input id="head" required maxLength={100} value={form.headName} onChange={e => set({ headName: e.target.value })} /></Field>
    <Field label="Nomor WhatsApp" htmlFor="phone" error={errors.phone} hint="Untuk tagihan dan kuitansi. Boleh kosong."><Input id="phone" type="tel" value={form.phone} onChange={e => set({ phone: e.target.value })} /></Field>
    <Field label="Status" htmlFor="status" hint={house ? 'Perubahan status berlaku mulai bulan ini. Bulan sebelumnya tidak berubah.' : 'Rumah kosong memakai tarif rumah kosong.'}>
      <NativeSelect id="status" value={form.status} onChange={e => set({ status: e.target.value as HouseStatus })}><option value="dihuni">Dihuni</option><option value="kosong">Kosong</option></NativeSelect>
    </Field>
    {!house && <Field label="Mulai ditagih" htmlFor="from" error={errors.billedFrom} hint="Bila rumah sudah membayar di muka, pilih bulan pertama yang belum dibayar."><Input id="from" type="month" required value={form.billedFrom} onChange={e => set({ billedFrom: e.target.value })} /></Field>}
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Penghuni</legend>
      {form.residents.map((r, index) => <div key={index} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border p-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Input aria-label={`Nama penghuni ${index + 1}`} placeholder="Nama" required value={r.name} onChange={e => resident(index, { name: e.target.value })} />
          <Input aria-label={`Hubungan penghuni ${index + 1}`} placeholder="Hubungan" value={r.relation} onChange={e => resident(index, { relation: e.target.value })} />
          <Input aria-label={`Telepon penghuni ${index + 1}`} placeholder="WhatsApp" type="tel" value={r.phone} onChange={e => resident(index, { phone: e.target.value })} />
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label={`Hapus penghuni ${index + 1}`} onClick={() => set({ residents: form.residents.filter((_, i) => i !== index) })}><X /></Button>
      </div>)}
      <Button type="button" variant="outline" size="sm" onClick={() => set({ residents: [...form.residents, { name: '', relation: '', phone: '' }] })}><Plus />Tambah penghuni</Button>
    </fieldset>
  </FormSheet>
}
