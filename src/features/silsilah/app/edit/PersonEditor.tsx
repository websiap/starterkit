/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ImagePlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Person } from '../../shared/types'
import { mergeForm } from '../../shared/mergeForm'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { queryClient, request } from '@/ui/shared'
import type { PersonDetail, PersonWrite } from '../../contract'
import { LIMITS } from '../../shared/validation'
import { photoUrl, uploadPhoto } from '../api'
import { PersonAvatar } from '../tree/PersonAvatar'
import { Field, reportFailure, selectClass } from './common'
import { birthDateProblem, EMPTY, FIELD_GROUPS, FIELD_LABELS, fieldText, payload, valuesOf, type Precision, type Values } from './personForm'
import { PhotoCropDialog } from './PhotoCropDialog'

/** A date that may be only a month or a year. The field holds what was typed; `birthDateOf` turns it into a date. */
function PartialDate({ id, precision, value, onChange }: { id: string; precision: Precision; value: string; onChange: (value: string) => void }) {
  if (precision === 'month') return <Input id={id} onChange={(event) => onChange(event.target.value)} placeholder="1950-08" type="month" value={value.slice(0, 7)} />
  if (precision === 'year') return <Input id={id} inputMode="numeric" onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="1950" value={value.slice(0, 4)} />
  return <Input id={id} onChange={(event) => onChange(event.target.value)} type="date" value={value} />
}

type Photo = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; dataUrl: string }

/** After a save lost the race: what came from the other person, and each field both of them changed. */
function ClashNotice({ mine, theirs, onTake }: { mine: Values; theirs: { values: Values; clashes: (keyof Values)[][] }; onTake: (keys: (keyof Values)[]) => void }) {
  const open = theirs.clashes.filter((keys) => keys.some((key) => mine[key] !== theirs.values[key]))
  // Simpan is at the bottom of a long form and this is at the top: bring it into view.
  const notice = useRef<HTMLDivElement>(null)
  useEffect(() => { notice.current?.scrollIntoView({ block: 'nearest' }) }, [theirs])
  return <div ref={notice} className="space-y-2 rounded-lg border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-50" role="alert">
    <p>Orang lain baru saja menyimpan perubahan. Isian mereka sudah dimasukkan ke kolom yang tidak Anda ubah. Periksa, lalu tekan Simpan lagi.</p>
    {open.length ? <ul className="space-y-2">
      {open.map((keys) => <li className="flex flex-wrap items-center justify-between gap-2" key={String(keys[0])}>
        <span className="min-w-0 break-words"><strong>{FIELD_LABELS[keys[0]!]}</strong> juga mereka ubah, menjadi: {keys.map((key) => fieldText(theirs.values, key)).join(', ')}. Yang dipakai sekarang isian Anda.</span>
        <Button onClick={() => onTake(keys)} size="sm" type="button" variant="outline">Pakai isian mereka</Button>
      </li>)}
    </ul> : null}
  </div>
}

function Form({ detail, open, onOpenChange, onSaved, onDeleted }: { detail?: PersonDetail; open: boolean; onOpenChange: (open: boolean) => void; onSaved?: (id: string) => void; onDeleted?: () => void }) {
  // What the form opened with, or what someone else saved since. Never follows a refetch by itself: a save sends only
  // what differs from it, so following would send this form's old fields over theirs.
  const [base, setBase] = useState<Values>(() => (detail ? valuesOf(detail.person) : EMPTY))
  const [values, setValues] = useState<Values>(base)
  const [theirs, setTheirs] = useState<{ values: Values; clashes: (keyof Values)[][] }>()
  const [photo, setPhoto] = useState<Photo>({ kind: 'keep' })
  const [version, setVersion] = useState(detail?.person.version)
  const [cropping, setCropping] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }))

  const dirty = photo.kind !== 'keep' || JSON.stringify(values) !== JSON.stringify(base)
  const person = detail?.person
  const [hadDetails] = useState(() => [base.birthOrder, base.city, base.province, base.country, base.postalCode, base.addressLine, base.notes].some(Boolean))
  const preview = photo.kind === 'new' ? photo.dataUrl : photo.kind === 'remove' ? undefined : person?.photoKey ? photoUrl(person.photoKey) : undefined

  async function save() {
    if (!values.displayName.trim()) return toast.error('Isi nama.')
    const problem = birthDateProblem(values)
    if (problem) return toast.error(problem)
    setBusy(true)
    try {
      let id = person?.id
      if (!person) {
        id = (await request<PersonWrite>('/api/silsilah/people', 'POST', payload(values, undefined))).person.id
      } else {
        const changes = payload(values, base)
        if (Object.keys(changes).length) await request<PersonWrite>(`/api/silsilah/people/${person.id}`, 'PATCH', { version, ...changes })
      }
      // The data is saved by now: a photo that fails must not leave the form open as if nothing was (a second
      // "Tambah" would make the same person twice).
      try {
        if (photo.kind === 'new') {
          await uploadPhoto(id!, photo.dataUrl)
          void queryClient.invalidateQueries()
        }
        if (photo.kind === 'remove' && person?.photoKey) await request(`/api/silsilah/people/${id}/no-photo`, 'DELETE')
        toast.success(person ? 'Perubahan disimpan.' : 'Orang ditambahkan.')
      } catch {
        toast.warning(`${person ? 'Perubahan' : 'Orangnya'} sudah disimpan, tetapi fotonya gagal. Buka orang itu dan coba fotonya lagi.`)
      }
      onOpenChange(false)
      onSaved?.(id!)
    } catch (error) {
      if (reportFailure(error) === 'conflict' && person) {
        // Keep what the user typed, take over what the other person saved elsewhere, and show where both wrote.
        try {
          const fresh = (await request<PersonDetail>(`/api/silsilah/people/${person.id}`)).person
          const stored = valuesOf(fresh)
          const merged = mergeForm(base, values, stored, FIELD_GROUPS)
          setValues(merged.values)
          setBase(stored)
          setTheirs({ values: stored, clashes: merged.clashes })
          setVersion(fresh.version)
        } catch { /* the toast already told them */ }
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <FormSheet busy={busy} dirty={dirty} onOpenChange={onOpenChange} onSubmit={() => void save()} open={open} submitLabel={person ? 'Simpan' : 'Tambah'}
      title={person ? 'Ubah data' : 'Tambah orang'} description={person ? person.displayName : 'Isi yang diketahui saja. Nama wajib; sisanya boleh menyusul.'}
      footer={person ? <Button disabled={busy} onClick={() => setDeleting(true)} type="button" variant="ghost"><Trash2 />Hapus</Button> : undefined}>
      <div className="space-y-4">
        {theirs ? <ClashNotice mine={values} onTake={(keys) => {
          setValues((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, theirs.values[key]])) }))
        }} theirs={theirs} /> : null}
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
          <Field htmlFor="pe-precision" label="Tanggal lahir yang diketahui">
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
        {/* Rarely known at first: closed, so a new person is a short form. Open when something is filled in. */}
        <details className="rounded-lg border p-3" open={hadDetails}>
          <summary className="cursor-pointer text-sm font-medium">Alamat, catatan, dan urutan anak (boleh dikosongkan)</summary>
          <div className="mt-3 space-y-4">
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
        </details>
      </div>
    </FormSheet>
    {cropping ? <PhotoCropDialog file={cropping} onCancel={() => setCropping(undefined)} onConfirm={(dataUrl) => { setPhoto({ kind: 'new', dataUrl }); setCropping(undefined) }} onError={(message) => { toast.error(message); setCropping(undefined) }} /> : null}
    {person ? <ConfirmDialog destructive confirmLabel="Hapus" description="Hubungannya dengan orang lain ikut terhapus. Bisa diurungkan dari halaman Riwayat, fotonya ikut kembali." onConfirm={async () => {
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
