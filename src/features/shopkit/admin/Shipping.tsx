/** @jsxImportSource react */
// Pengaturan > Pengiriman: couriers, rounding and Ambil di Toko, a quote tool, and the region data.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Plus, RefreshCw, Trash2, Truck } from 'lucide-react'
import { toast } from 'sonner'
import type { District, RegionStatus } from '@/features/shopkit/region-data'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { WEIGHT_ROUNDING, type CourierSummary, type ShippingOption, type ShippingSettings, type WeightRounding } from '@/features/shopkit/shipping'
import { Badge } from '@/ui/components/badge'
import { Checkbox } from '@/ui/components/checkbox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { DistrictPicker } from './DistrictPicker'
import { NumberInput } from './NumberInput'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { CourierSheet } from './CourierForm'
import { Field, Select, Side } from './fields'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

const API = '/api/admin/shopkit/regions'
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function Shipping() {
  const { data, error } = useQuery<RegionStatus>({ queryKey: [API] })
  return <div className="space-y-6">
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    <PageHeader title="Pengiriman" description="Kurir, ongkos kirim, dan data wilayah untuk alamat." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <Couriers />
        {data && <RegionCard status={data} />}
      </div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <ShippingOptions />
        {data && data.counts.districts > 0 && <QuoteTool />}
      </div>
    </div>
  </div>
}

function Couriers() {
  const { data } = useQuery<CourierSummary[]>({ queryKey: ['/api/admin/shopkit/couriers'] })
  const [params, setParams] = useSearchParams()
  const [removing, setRemoving] = useState<CourierSummary | null>(null)
  const raw = params.get('courier')
  const editing: 'new' | number | null = raw === 'new' ? 'new' : raw && /^\d+$/.test(raw) ? Number(raw) : null
  const openSheet = (target: 'new' | number | null) => {
    const next = new URLSearchParams(params)
    if (target === null) next.delete('courier')
    else next.set('courier', String(target))
    setParams(next, { replace: true })
  }
  return <Card>
    <CardHeader className="flex flex-row items-start justify-between gap-3">
      <div className="space-y-1.5"><CardTitle>Kurir</CardTitle><CardDescription>Kurir toko sendiri dengan tarif per wilayah, atau ongkir yang dihitung staf.</CardDescription></div>
      <Button size="sm" onClick={() => openSheet('new')}><Plus />Tambah Kurir</Button>
    </CardHeader>
    <CardContent className="px-0">
      {data?.length === 0 && <p className="px-6 text-sm text-muted-foreground">Belum ada kurir. Pembeli belum bisa memilih pengiriman.</p>}
      <ul className="divide-y">{data?.map((courier) => <li key={courier.id} className="flex items-center gap-3 px-6 py-2.5">
        {courier.image ? <img src={`/media/${courier.image}`} alt="" className="size-8 rounded border object-cover" /> : <span className="grid size-8 place-items-center rounded border bg-muted text-muted-foreground"><Truck className="size-4" /></span>}
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => openSheet(courier.id)} className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline">{courier.name}</button>
          <p className="text-xs text-muted-foreground">{courier.mode === 'staff' ? 'Dihitung oleh Staf' : 'Dihitung di Checkout'} · {courier.rates} wilayah
            {courier.missing > 0 && <span className="text-amber-700 dark:text-amber-400"> · {courier.missing} wilayah perlu diperiksa</span>}</p>
        </div>
        {courier.hidden && <Badge variant="secondary">Tersembunyi</Badge>}
        <RowActions label={`Aksi untuk ${courier.name}`} actions={[{ label: 'Edit', icon: Pencil, onSelect: () => openSheet(courier.id) }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(courier) }]} />
      </li>)}</ul>
    </CardContent>
    <CourierSheet target={editing} onClose={() => openSheet(null)} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus kurir “${removing?.name ?? ''}”?`} description="Kurir ini tidak lagi muncul di checkout."
      onConfirm={async () => { if (removing) { await request(`/api/admin/shopkit/couriers/${removing.id}`, 'DELETE'); toast.success('Kurir dihapus.') } }} />
  </Card>
}

function ShippingOptions() {
  const { data } = useQuery<ShippingSettings>({ queryKey: ['/api/admin/shopkit/shipping'] })
  return data ? <ShippingOptionsForm key={JSON.stringify(data)} initial={data} /> : null
}

function ShippingOptionsForm({ initial }: { initial: ShippingSettings }) {
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  async function save() {
    setBusy(true)
    try { await request('/api/admin/shopkit/shipping', 'PUT', form); toast.success('Pengaturan pengiriman tersimpan.') }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <Side title="Pengaturan">
    <Field id="weightRounding" label="Pembulatan berat" hint="Untuk tarif per kg. Paling sedikit 1 kg; berat volume (P×L×T/6000) dipakai bila lebih besar.">
      <Select id="weightRounding" value={form.weightRounding} options={WEIGHT_ROUNDING} onChange={(v) => setForm({ ...form, weightRounding: v as WeightRounding })} />
    </Field>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.pickup} onCheckedChange={(on) => setForm({ ...form, pickup: on === true })} />Ambil di Toko</label>
    {form.pickup && <Field id="pickupNote" label="Catatan Ambil di Toko" hint="mis. jam buka. Alamat toko diambil dari General.">
      <Input id="pickupNote" maxLength={300} value={form.pickupNote} onChange={(e) => setForm({ ...form, pickupNote: e.target.value })} />
    </Field>}
    <Button type="button" size="sm" disabled={!dirty || busy} onClick={() => void save()}>Simpan</Button>
  </Side>
}

/** Cek ongkir: what a buyer in a kecamatan would see, for a weight. */
function QuoteTool() {
  const [district, setDistrict] = useState<District | null>(null)
  const [grams, setGrams] = useState<number | null>(1000)
  const { data } = useQuery<ShippingOption[]>({
    queryKey: [`/api/admin/shopkit/shipping/quote?district=${district?.code ?? ''}&grams=${grams ?? 0}`], enabled: !!district && grams !== null,
  })
  return <Side title="Cek ongkir">
    <Field id="quoteDistrict" label="Kecamatan tujuan"><DistrictPicker id="quoteDistrict" value={district?.code ?? ''} onChange={setDistrict} /></Field>
    <Field id="quoteGrams" label="Berat (gram)"><NumberInput id="quoteGrams" value={grams} onChange={setGrams} /></Field>
    {district && data && (data.length === 0
      ? <p className="text-sm text-muted-foreground">Tidak ada pengiriman ke kecamatan ini.</p>
      : <ul className="divide-y rounded-md border text-sm">{data.map((option) => <li key={option.courierId ?? 'pickup'} className="flex justify-between gap-2 px-3 py-2">
        <span>{option.name}{option.estimate && <span className="block text-xs text-muted-foreground">{option.estimate}</span>}</span>
        <span className="tabular-nums">{option.cost === null ? 'Dihitung staf' : option.cost === 0 ? 'Gratis' : rupiah(option.cost)}</span>
      </li>)}</ul>)}
  </Side>
}

function RegionCard({ status }: { status: RegionStatus }) {
  const client = useQueryClient()
  const [syncing, setSyncing] = useState(false)
  const [source, setSource] = useState(status.source)
  const [sourceError, setSourceError] = useState('')
  const empty = status.counts.districts === 0

  async function sync() {
    setSyncing(true)
    try {
      const result = await request<{ changed: boolean; version: string | null }>(`${API}/sync`, 'POST')
      toast.success(result.changed ? `Data wilayah diperbarui ke versi ${result.version}.` : 'Data wilayah sudah yang terbaru.')
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyinkronkan data wilayah.') } finally { setSyncing(false) }
  }

  async function saveSource() {
    setSourceError('')
    try {
      client.setQueryData([API], await request<RegionStatus>(API, 'PUT', { source }))
      toast.success('Sumber data wilayah disimpan.')
    } catch (failure) {
      const errors = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> }).errors : undefined
      setSourceError(errors?.source ?? (failure instanceof Error ? failure.message : 'Gagal menyimpan.'))
    }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Data wilayah</CardTitle>
      <CardDescription>Provinsi, kabupaten/kota, kecamatan, dan kode pos, disalin dari aplikasi wilayah. Pencarian alamat dan ongkir memakai salinan ini, jadi checkout tidak bergantung pada aplikasi itu.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      {empty
        ? <Alert role="status"><AlertDescription>Data wilayah belum ada. Sinkronkan sekarang agar alamat toko dan pembeli bisa dicari.</AlertDescription></Alert>
        : <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Versi</dt><dd className="font-medium">{status.version}</dd></div>
          <div><dt className="text-muted-foreground">Dasar data</dt><dd>{status.dataSource || '–'}</dd></div>
          <div><dt className="text-muted-foreground">Isi</dt><dd>{formatNumber(status.counts.provinces)} provinsi, {formatNumber(status.counts.regencies)} kabupaten/kota, {formatNumber(status.counts.districts)} kecamatan, {formatNumber(status.counts.postalCodes)} kode pos</dd></div>
          <div><dt className="text-muted-foreground">Terakhir diperbarui</dt><dd>{status.syncedAt ? time.format(status.syncedAt) : '–'}{status.checkedAt && status.checkedAt !== status.syncedAt ? ` · dicek ${time.format(status.checkedAt)}` : ''}</dd></div>
        </dl>}
      <Button type="button" onClick={() => void sync()} disabled={syncing}><RefreshCw className={syncing ? 'animate-spin' : undefined} />{syncing ? 'Menyinkronkan…' : 'Sinkronkan sekarang'}</Button>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void saveSource() }}>
        <Field id="regionSource" label="Sumber data" error={sourceError} hint="Alamat aplikasi wilayah. Ganti hanya bila memakai salinan sendiri." className="min-w-72 flex-1 space-y-1.5">
          <Input id="regionSource" value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} />
        </Field>
        <Button type="submit" variant="outline" disabled={source === status.source}>Simpan sumber</Button>
      </form>
      {status.attribution && <p className="border-t pt-3 text-xs text-muted-foreground">{status.attribution}</p>}
    </CardContent>
  </Card>
}
