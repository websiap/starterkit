/** @jsxImportSource react */
// Pengaturan > Pengiriman > Kurir: Berdu's custom courier form. Rates per region; the most specific region wins.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { COURIER_LIMITS, type Courier, type CourierInput, type CourierRateView, type RateKind } from '@/features/shopkit/shipping'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState } from '@/ui/page'
import { FormPage } from '@/ui/FormPage'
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

const empty: Form = { name: '', mode: 'checkout', note: '', image: null, hidden: false, rates: [{ region: '', label: 'Seluruh Indonesia', missing: false, kind: 'per_kg', price: null, estimate: '' }] }
const formOf = ({ id: _id, ...courier }: Detail): Form => courier
const inputOf = (form: Form) => ({ ...form, rates: form.rates.map(({ region, kind, price, estimate }) => ({ region, kind, price: form.mode === 'staff' ? 0 : price, estimate })) })

/** `/admin/settings/shipping/courier/new` and `/admin/settings/shipping/courier/edit/:id`. */
export default function CourierRoute() {
  const { id } = useParams()
  if (!id) return <CourierForm key="new" />
  return <ExistingCourier key={id} id={id} />
}

function ExistingCourier({ id }: { id: string }) {
  const { data, error } = useQuery<Detail>({ queryKey: [`${API}/${id}`], gcTime: 0, refetchOnWindowFocus: false, retry: false })
  if (error) return error.message === 'Kurir tidak ditemukan.'
    ? <EmptyState title="Kurir tidak ditemukan" action={<Link className="text-primary underline" to="/admin/settings/shipping">Kembali ke Pengiriman</Link>} />
    : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <CourierForm courier={data} /> : <p role="status">Memuat kurir…</p>
}

function CourierForm({ courier }: { courier?: Detail }) {
  const initial = courier ? formOf(courier) : empty
  const [form, setForm] = useState<Form>(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(courier)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const staff = form.mode === 'staff'
  const setRate = (i: number, patch: Partial<Rate>) => setForm({ ...form, rates: form.rates.map((r, j) => (j === i ? { ...r, ...patch } : r)) })

  async function save(_action: string, leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<Courier>(saved ? `${API}/${saved.id}` : API, saved ? 'PUT' : 'POST', inputOf(form))
      toast.success(saved ? 'Kurir tersimpan.' : 'Kurir ditambahkan.')
      setBaseline(form); setSaved({ ...result, rates: form.rates.map((r) => ({ ...r, price: r.price ?? 0 })) })
      if (!saved) leave(() => void navigate(`/admin/settings/shipping/courier/edit/${result.id}`, { replace: true }))
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan kurir.')
    } finally { setBusy(false) }
  }

  return <FormPage title={saved ? saved.name : 'Tambah Kurir'} back={{ to: '/admin/settings/shipping', label: 'Pengiriman' }} dirty={dirty} busy={busy}
    actions={[{ id: 'save', label: 'Simpan', primary: true }]} onAction={(id, leave) => void save(id, leave)}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <Card><CardContent className="space-y-4">
          <Field id="name" label="Nama" error={errors.name}><Input id="name" autoFocus={!saved} maxLength={COURIER_LIMITS.name} value={form.name} placeholder="mis. Kurir Toko" onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Tarif</legend>
            {([['checkout', 'Dihitung di Checkout', 'Ongkir dihitung dari tarif wilayah di bawah.'], ['staff', 'Dihitung oleh Staf', 'Pembeli checkout tanpa ongkir; staf mengisinya, lalu pembeli membayar.']] as const).map(([mode, label, hint]) =>
              <label key={mode} className="flex items-start gap-2 text-sm">
                <input type="radio" name="mode" className="mt-1" checked={form.mode === mode} onChange={() => setForm({ ...form, mode })} />
                <span><span className="font-medium">{label}</span><span className="block text-muted-foreground">{hint}</span></span>
              </label>)}
          </fieldset>
        </CardContent></Card>

        <Card>
          <CardHeader><CardTitle>Wilayah</CardTitle><CardDescription>Kurir hanya muncul untuk alamat di wilayah ini. {staff ? '' : 'Untuk alamat yang masuk beberapa wilayah, wilayah paling spesifik yang dipakai.'}</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <ul className="space-y-2">{form.rates.map((rate, i) => <li key={rate.region || 'all'} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
              <div className="min-w-44 flex-1 text-sm">
                <p className="font-medium">{rate.region === '' ? 'Ke seluruh penjuru Indonesia' : rate.label}</p>
                {rate.missing && <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3" />Kode {rate.region} tidak ada lagi di data wilayah.</p>}
              </div>
              {!staff && <>
                <select aria-label={`Jenis tarif ${rate.label}`} className={SELECT} value={rate.kind} onChange={(e) => setRate(i, { kind: e.target.value as RateKind })}>
                  <option value="per_kg">Per kg</option><option value="flat">Flat</option>
                </select>
                <NumberInput aria-label={`Tarif ${rate.label} (Rp)`} placeholder="Rp" className="w-32" value={rate.price} onChange={(price) => setRate(i, { price })} />
                <Input aria-label={`Estimasi ${rate.label}`} placeholder="Estimasi, mis. 2-3 hari" className="w-44" maxLength={COURIER_LIMITS.estimate} value={rate.estimate} onChange={(e) => setRate(i, { estimate: e.target.value })} />
              </>}
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${rate.label}`} disabled={form.rates.length === 1}
                onClick={() => setForm({ ...form, rates: form.rates.filter((_, j) => j !== i) })}><Trash2 /></Button>
            </li>)}</ul>
            {errors.rates && <p className="text-sm text-destructive" role="alert">{errors.rates}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-64 flex-1"><RegionSearch exclude={form.rates.map((r) => r.region)} placeholder="Tambah wilayah: cari provinsi, kota, atau kecamatan"
                onPick={(hit) => setForm({ ...form, rates: [...form.rates, { region: hit.code, label: hit.label, missing: false, kind: 'per_kg', price: null, estimate: '' }] })} /></div>
              {!form.rates.some((r) => r.region === '') && <Button type="button" variant="outline" onClick={() => setForm({ ...form, rates: [{ region: '', label: 'Seluruh Indonesia', missing: false, kind: 'per_kg', price: null, estimate: '' }, ...form.rates] })}>Seluruh Indonesia</Button>}
            </div>
          </CardContent>
        </Card>
      </div>

      <aside className="space-y-4">
        <Card className="gap-3 py-4"><CardContent className="space-y-4 px-4">
          <Field id="note" label="Catatan" error={errors.note} hint="Tampil di checkout.">
            <Textarea id="note" maxLength={COURIER_LIMITS.note} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <Field id="image" label="Gambar" error={errors.image}><ImagesField max={1} value={form.image ? [form.image] : []} onChange={(keys) => setForm({ ...form, image: keys[0] ?? null })} disabled={busy} /></Field>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.hidden} onCheckedChange={(on) => setForm({ ...form, hidden: on === true })} />Tersembunyi</label>
        </CardContent></Card>
      </aside>
    </div>
  </FormPage>
}
