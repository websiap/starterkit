/** @jsxImportSource react */
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ImagePlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Person } from '../../shared/types'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import type { PersonDetail, PersonWrite } from '../../contract'
import { LIMITS } from '../../shared/validation'
import { photoUrl, uploadPhoto } from '../api'
import { PersonAvatar } from '../tree/PersonAvatar'
import { Field, reportFailure, selectClass } from './common'
import { PhotoCropDialog } from './PhotoCropDialog'

type Precision = Person['birthDatePrecision']
type Values = {
  displayName: string; gender: Person['gender']; precision: Precision; birthDate: string; deathDate: string; isDeceased: boolean
  birthOrder: string; notes: string; addressLine: string; city: string; province: string; country: string; postalCode: string
}

const EMPTY: Values = { displayName: '', gender: 'unspecified', precision: 'exact', birthDate: '', deathDate: '', isDeceased: false, birthOrder: '', notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '' }

const valuesOf = (person: Person): Values => ({
  displayName: person.displayName, gender: person.gender, precision: person.birthDatePrecision, birthDate: person.birthDate ?? '', deathDate: person.deathDate ?? '',
  isDeceased: Boolean(person.isDeceased), birthOrder: person.birthOrderOverride ? String(person.birthOrderOverride) : '', notes: person.notes,
  addressLine: person.addressLine, city: person.city, province: person.province, country: person.country, postalCode: person.postalCode,
})

/** A date that may be only a month or a year: stored as `yyyy-MM-dd` (the first day), the precision kept beside it. */
function PartialDate({ id, precision, value, onChange }: { id: string; precision: Precision; value: string; onChange: (value: string) => void }) {
  if (precision === 'month') return <Input id={id} onChange={(event) => onChange(event.target.value ? `${event.target.value}-01` : '')} type="month" value={value.slice(0, 7)} />
  if (precision === 'year') return <Input id={id} max={9999} min={1} onChange={(event) => onChange(/^\d{4}$/.test(event.target.value) ? `${event.target.value}-01-01` : '')} placeholder="1950" type="number" value={value.slice(0, 4)} />
  return <Input id={id} onChange={(event) => onChange(event.target.value)} type="date" value={value} />
}

/** The fields to send: everything on create, only what changed on update. */
type Payload = Record<string, string | number | boolean | null>

function payload(values: Values, initial: Values | undefined): Payload {
  const all: Payload = {
    displayName: values.displayName, gender: values.gender, birthDate: values.birthDate || null, birthDatePrecision: values.precision,
    deathDate: values.deathDate || null, isDeceased: values.isDeceased || Boolean(values.deathDate), birthOrderOverride: values.birthOrder ? Number(values.birthOrder) : null,
    notes: values.notes, addressLine: values.addressLine, city: values.city, province: values.province, country: values.country, postalCode: values.postalCode,
  }
  if (!initial) return all
  const before = payload(initial, undefined)
  return Object.fromEntries(Object.entries(all).filter(([key, value]) => value !== before[key]))
}

type Photo = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; dataUrl: string }

function Form({ detail, open, onOpenChange, onSaved, onDeleted }: { detail?: PersonDetail; open: boolean; onOpenChange: (open: boolean) => void; onSaved?: (id: string) => void; onDeleted?: () => void }) {
  const initial = useMemo(() => (detail ? valuesOf(detail.person) : undefined), [detail])
  const [values, setValues] = useState<Values>(initial ?? EMPTY)
  const [photo, setPhoto] = useState<Photo>({ kind: 'keep' })
  const [version, setVersion] = useState(detail?.person.version)
  const [cropping, setCropping] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }))

  const dirty = photo.kind !== 'keep' || JSON.stringify(values) !== JSON.stringify(initial ?? EMPTY)
  const person = detail?.person
  const preview = photo.kind === 'new' ? photo.dataUrl : photo.kind === 'remove' ? undefined : person?.photoKey ? photoUrl(person.photoKey) : undefined

  async function save() {
    if (!values.displayName.trim()) return toast.error('Isi nama.')
    setBusy(true)
    try {
      let id = person?.id
      if (!person) {
        id = (await request<PersonWrite>('/api/silsilah/people', 'POST', payload(values, undefined))).person.id
      } else {
        const changes = payload(values, initial)
        if (Object.keys(changes).length) await request<PersonWrite>(`/api/silsilah/people/${person.id}`, 'PATCH', { version, ...changes })
      }
      if (photo.kind === 'new') await uploadPhoto(id!, photo.dataUrl)
      if (photo.kind === 'remove' && person?.photoKey) await request(`/api/silsilah/people/${id}/no-photo`, 'DELETE')
      toast.success(person ? 'Perubahan disimpan.' : 'Orang ditambahkan.')
      onOpenChange(false)
      onSaved?.(id!)
    } catch (error) {
      if (reportFailure(error) === 'conflict' && person) {
        // Keep what the user typed, but base the next save on the version that is stored now.
        try { setVersion((await request<PersonDetail>(`/api/silsilah/people/${person.id}`)).person.version) } catch { /* the toast already told them */ }
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <FormSheet busy={busy} dirty={dirty} onOpenChange={onOpenChange} onSubmit={() => void save()} open={open} submitLabel={person ? 'Simpan' : 'Tambah'}
      title={person ? 'Ubah orang' : 'Tambah orang'} description={person ? person.displayName : 'Isi yang diketahui saja. Nama wajib; sisanya boleh menyusul.'}
      footer={person ? <Button disabled={busy} onClick={() => setDeleting(true)} type="button" variant="ghost"><Trash2 />Hapus</Button> : undefined}>
      <div className="space-y-4">
        <div className="flex items-center gap-4">
          {preview
            ? <img alt="" className="size-16 rounded-full border object-cover" src={preview} />
            : <PersonAvatar person={{ ...(person ?? ({ id: 'baru', createdAt: '', birthDatePrecision: 'exact', notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '' } as Person)), displayName: values.displayName || '?', gender: values.gender, photoUrl: undefined }} size={64} />}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => file.current?.click()} size="sm" type="button" variant="outline"><ImagePlus />{preview ? 'Ganti foto' : 'Tambah foto'}</Button>
            {preview ? <Button onClick={() => setPhoto({ kind: 'remove' })} size="sm" type="button" variant="ghost">Hapus foto</Button> : null}
          </div>
          <input accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { setCropping(event.target.files?.[0]); event.target.value = '' }} ref={file} type="file" />
        </div>
        <Field htmlFor="pe-name" label="Nama">
          <Input autoFocus id="pe-name" maxLength={LIMITS.name} onChange={(event) => set('displayName', event.target.value)} value={values.displayName} />
        </Field>
        <Field htmlFor="pe-gender" label="Jenis kelamin">
          <select className={selectClass} id="pe-gender" onChange={(event) => set('gender', event.target.value as Person['gender'])} value={values.gender}>
            <option value="unspecified">Tidak disebut</option><option value="female">Perempuan</option><option value="male">Laki-laki</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field htmlFor="pe-precision" label="Ketelitian tanggal lahir">
            <select className={selectClass} id="pe-precision" onChange={(event) => { set('precision', event.target.value as Precision); set('birthDate', '') }} value={values.precision}>
              <option value="exact">Tanggal lengkap</option><option value="month">Bulan dan tahun</option><option value="year">Tahun saja</option>
            </select>
          </Field>
          <Field htmlFor="pe-birth" label="Lahir"><PartialDate id="pe-birth" onChange={(value) => set('birthDate', value)} precision={values.precision} value={values.birthDate} /></Field>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div><p className="text-sm font-medium">Sudah wafat</p><p className="text-xs text-muted-foreground">Nyalakan juga bila tanggalnya tidak diketahui.</p></div>
          <Switch aria-label="Sudah wafat" checked={values.isDeceased || Boolean(values.deathDate)} disabled={Boolean(values.deathDate)} onCheckedChange={(checked) => set('isDeceased', checked)} />
        </div>
        {values.isDeceased || values.deathDate ? <Field htmlFor="pe-death" label="Tanggal wafat"><Input id="pe-death" onChange={(event) => set('deathDate', event.target.value)} type="date" value={values.deathDate} /></Field> : null}
        <Field hint="Isi bila urutan anak tidak bisa dihitung dari tanggal lahir." htmlFor="pe-order" label="Anak ke-">
          <Input id="pe-order" min={1} onChange={(event) => set('birthOrder', event.target.value)} type="number" value={values.birthOrder} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field htmlFor="pe-city" label="Kota"><Input id="pe-city" maxLength={LIMITS.address} onChange={(event) => set('city', event.target.value)} value={values.city} /></Field>
          <Field htmlFor="pe-province" label="Provinsi"><Input id="pe-province" maxLength={LIMITS.address} onChange={(event) => set('province', event.target.value)} value={values.province} /></Field>
          <Field htmlFor="pe-country" label="Negara"><Input id="pe-country" maxLength={LIMITS.address} onChange={(event) => set('country', event.target.value)} value={values.country} /></Field>
          <Field htmlFor="pe-postal" label="Kode pos"><Input id="pe-postal" maxLength={LIMITS.address} onChange={(event) => set('postalCode', event.target.value)} value={values.postalCode} /></Field>
        </div>
        <Field htmlFor="pe-address" label="Alamat"><Input id="pe-address" maxLength={LIMITS.address} onChange={(event) => set('addressLine', event.target.value)} value={values.addressLine} /></Field>
        <Field htmlFor="pe-notes" label="Catatan"><Textarea id="pe-notes" maxLength={LIMITS.notes} onChange={(event) => set('notes', event.target.value)} rows={4} value={values.notes} /></Field>
      </div>
    </FormSheet>
    {cropping ? <PhotoCropDialog file={cropping} onCancel={() => setCropping(undefined)} onConfirm={(dataUrl) => { setPhoto({ kind: 'new', dataUrl }); setCropping(undefined) }} onError={(message) => { toast.error(message); setCropping(undefined) }} /> : null}
    {person ? <ConfirmDialog destructive confirmLabel="Hapus" description="Hubungannya dengan orang lain ikut terhapus. Ini tidak bisa dibatalkan." onConfirm={async () => {
      try {
        await request(`/api/silsilah/people/${person.id}?version=${version}`, 'DELETE')
        toast.success('Orang dihapus.')
        onOpenChange(false)
        onDeleted?.()
      } catch (error) {
        reportFailure(error)
        throw error instanceof Error ? error : new Error('Gagal menghapus.')
      }
    }} onOpenChange={setDeleting} open={deleting} title={`Hapus ${person.displayName}?`} /> : null}
  </>
}

/** Adds a person (no `personId`) or changes one. Loads the full record (notes and address) before showing the form. */
export function PersonEditor({ personId, open, onOpenChange, onSaved, onDeleted }: { personId?: string; open: boolean; onOpenChange: (open: boolean) => void; onSaved?: (id: string) => void; onDeleted?: () => void }) {
  const detail = useQuery({ queryKey: [`/api/silsilah/people/${personId}`], queryFn: () => request<PersonDetail>(`/api/silsilah/people/${personId}`), enabled: Boolean(personId) && open, staleTime: 0 })
  if (!open) return null
  if (personId && !detail.data) return null
  return <Form detail={detail.data} key={personId ?? 'new'} onDeleted={onDeleted} onOpenChange={onOpenChange} onSaved={onSaved} open={open} />
}
