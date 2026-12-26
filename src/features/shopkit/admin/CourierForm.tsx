/** @jsxImportSource react */
// Pengaturan > Pengiriman > Kurir: custom courier form inside a wide FormSheet. Rates per region; most specific wins.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { COURIER_LIMITS, type Courier, type CourierInput, type CourierRateView, type RateKind } from '@/features/shopkit/shipping'
import { TRACKING_URL_MAX } from '@/features/shopkit/tracking-link'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request, RequestError } from '@/ui/shared'
import { Field } from './fields'
import { ImagesField } from './ImagesField'
import { NumberInput } from './NumberInput'
import { RegionSearch } from './RegionSearch'

const API = '/api/admin/shopkit/couriers'
const SELECT = 'h-9 rounded-md border border-input bg-background px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
type Detail = Omit<Courier, 'rates'> & { rates: CourierRateView[] }
type Rate = Omit<CourierRateView, 'price'> & { price: number | null }
type Form = Omit<CourierInput, 'rates'> & { rates: Rate[] }

const empty: Form = { name: '', mode: 'checkout', note: '', image: null, hidden: false, trackingUrl: '', rates: [{ region: '', label: 'Seluruh Indonesia', missing: false, kind: 'per_kg', price: null, estimate: '' }] }
const formOf = ({ id: _id, ...courier }: Detail): Form => courier
const inputOf = (form: Form) => ({ ...form, rates: form.rates.map(({ region, kind, price, estimate }) => ({ region, kind, price: form.mode === 'staff' ? 0 : price, estimate })) })

export function CourierSheet({ target, onClose }: { target: 'new' | number | null; onClose: () => void }) {
  if (target === null) return null
  if (target === 'new') return <CourierSheetForm key="new" onClose={onClose} />
  return <ExistingCourierSheet key={target} id={target} onClose={onClose} />
}

function ExistingCourierSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error } = useQuery<Detail>({ queryKey: [`${API}/${id}`], gcTime: 0, refetchOnWindowFocus: false, retry: false })
  if (data) return <CourierSheetForm courier={data} onClose={onClose} />
  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title="Edit Kurir" dirty={false} busy onSubmit={() => {}} wide>
    {error
      ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
      : <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>}
  </FormSheet>
}

function CourierSheetForm({ courier, onClose }: { courier?: Detail; onClose: () => void }) {
  const initial = courier ? formOf(courier) : empty
  const [form, setForm] = useState<Form>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const client = useQueryClient()
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const staff = form.mode === 'staff'
  const setRate = (i: number, patch: Partial<Rate>) => setForm({ ...form, rates: form.rates.map((r, j) => (j === i ? { ...r, ...patch } : r)) })

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request<Courier>(courier ? `${API}/${courier.id}` : API, courier ? 'PUT' : 'POST', inputOf(form))
      toast.success(courier ? 'Kurir disimpan.' : 'Kurir ditambahkan.')
      await client.invalidateQueries({ queryKey: [API] })
      onClose()
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa kolom yang ditandai.') } else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan kurir.')
    } finally { setBusy(false) }
  }

  return <>
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={courier ? courier.name : 'Tambah Kurir'}
      description="Atur tarif per wilayah, atau biarkan ongkir dihitung oleh staf."
      dirty={dirty} busy={busy} onSubmit={() => void save()} wide
      footer={courier && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setDeleting(true)}><Trash2 />Hapus</Button>}>
      <div className="space-y-4">
        <Field id="courier-name" label="Nama" error={errors.name}>
          <Input id="courier-name" autoFocus={!courier} maxLength={COURIER_LIMITS.name} value={form.name} placeholder="mis. Kurir Toko" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Tarif</legend>
          {([['checkout', 'Dihitung di Checkout', 'Ongkir dihitung dari tarif wilayah di bawah.'], ['staff', 'Dihitung oleh Staf', 'Pembeli checkout tanpa ongkir; staf mengisinya, lalu pembeli membayar.']] as const).map(([mode, label, hint]) =>
            <label key={mode} className="flex items-start gap-2 text-sm">
              <input type="radio" name="mode" className="mt-1" checked={form.mode === mode} onChange={() => setForm({ ...form, mode })} />
              <span><span className="font-medium">{label}</span><span className="block text-muted-foreground">{hint}</span></span>
            </label>)}
        </fieldset>
      </div>

      <div className="space-y-3 border-t pt-4">
        <div>
          <h3 className="text-sm font-medium">Wilayah</h3>
          <p className="text-xs text-muted-foreground">Kurir hanya muncul untuk alamat di wilayah ini. {staff ? '' : 'Untuk alamat yang masuk beberapa wilayah, wilayah paling spesifik yang dipakai.'}</p>
        </div>
        <ul className="space-y-2">{form.rates.map((rate, i) => <li key={rate.region || 'all'} className="space-y-2 rounded-md border p-2.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{rate.region === '' ? 'Ke seluruh penjuru Indonesia' : rate.label}</p>
              {rate.missing && <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3" />Kode {rate.region} tidak ada lagi di data wilayah.</p>}
            </div>
            <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Hapus ${rate.label}`} disabled={form.rates.length === 1}
              onClick={() => setForm({ ...form, rates: form.rates.filter((_, j) => j !== i) })}><Trash2 /></Button>
          </div>
          {!staff && <div className="flex flex-wrap items-center gap-2">
            <select aria-label={`Jenis tarif ${rate.label}`} className={SELECT} value={rate.kind} onChange={(e) => setRate(i, { kind: e.target.value as RateKind })}>
              <option value="per_kg">Per kg</option><option value="flat">Flat</option>
            </select>
            <NumberInput aria-label={`Tarif ${rate.label} (Rp)`} placeholder="Rp" className="w-32" value={rate.price} onChange={(price) => setRate(i, { price })} />
            <Input aria-label={`Estimasi ${rate.label}`} placeholder="Estimasi, mis. 2-3 hari" className="min-w-40 flex-1" maxLength={COURIER_LIMITS.estimate} value={rate.estimate} onChange={(e) => setRate(i, { estimate: e.target.value })} />
          </div>}
        </li>)}</ul>
        {errors.rates && <p className="text-sm text-destructive" role="alert">{errors.rates}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-56 flex-1"><RegionSearch exclude={form.rates.map((r) => r.region)} placeholder="Tambah wilayah: cari provinsi, kota, atau kecamatan"
            onPick={(hit) => setForm({ ...form, rates: [...form.rates, { region: hit.code, label: hit.label, missing: false, kind: 'per_kg', price: null, estimate: '' }] })} /></div>
          {!form.rates.some((r) => r.region === '') && <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, rates: [{ region: '', label: 'Seluruh Indonesia', missing: false, kind: 'per_kg', price: null, estimate: '' }, ...form.rates] })}>Seluruh Indonesia</Button>}
        </div>
      </div>

      <div className="space-y-4 border-t pt-4">
        <Field id="courier-note" label="Catatan" error={errors.note} hint="Tampil di checkout.">
          <Textarea id="courier-note" maxLength={COURIER_LIMITS.note} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
        <Field id="courier-tracking" label="Alamat lacak" error={errors.trackingUrl}
          hint={<>Boleh kosong. Halaman kurir untuk melihat status resi, mis. {'https://contoh.id/lacak?resi={{ tracking_code }}'}. Nomor resi mengisi {'{{ tracking_code }}'}. JNE, J&amp;T, SiCepat, dan kurir besar lain sudah dikenali dari namanya.</>}>
          <Input id="courier-tracking" type="url" inputMode="url" maxLength={TRACKING_URL_MAX} value={form.trackingUrl} aria-invalid={!!errors.trackingUrl} placeholder="https://" onChange={(e) => setForm({ ...form, trackingUrl: e.target.value })} />
        </Field>
        <Field id="courier-image" label="Gambar" error={errors.image}>
          <ImagesField max={1} value={form.image ? [form.image] : []} onChange={(keys) => setForm({ ...form, image: keys[0] ?? null })} disabled={busy} />
        </Field>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox className="mt-0.5" checked={form.hidden} onCheckedChange={(on) => setForm({ ...form, hidden: on === true })} />
          <span>
            <span className="block font-medium">Tersembunyi</span>
            <span className="block text-xs text-muted-foreground">Kurir tidak ditampilkan ke pembeli saat checkout, tetapi tetap tersimpan.</span>
          </span>
        </label>
      </div>
    </FormSheet>
    {courier && <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus"
      title={`Hapus kurir “${courier.name}”?`} description="Kurir ini tidak lagi muncul di checkout."
      onConfirm={async () => {
        await request(`${API}/${courier.id}`, 'DELETE')
        toast.success('Kurir dihapus.')
        await client.invalidateQueries({ queryKey: [API] })
        onClose()
      }} />}
  </>
}
