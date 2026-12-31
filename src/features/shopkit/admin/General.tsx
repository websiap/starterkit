/** @jsxImportSource react */
// Pengaturan > General, laid out as in Berdu: the store on the left, product and order rules in the right column.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AdminLink } from './RequireAccess'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import { updatePublicSettings } from '@/ui/site'
import {
  EXPIRE_AFTER, EXPIRY_WARNING, INVOICE_FORMAT_OPTIONS, OUT_OF_STOCK, REDUCE_STOCK_ON, TIMEZONES, UNPAID_REMINDER,
  type GeneralSettings, type InvoiceFormat,
} from '../contract'
import type { District, RegionStatus } from '../region-data'
import { formatInvoice, localDate } from '../invoice'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'
import { DistrictPicker } from './DistrictPicker'
import { Field, Select, Side } from './fields'

const API = '/api/admin/shopkit/general'

export default function GeneralRoute() {
  // The form reads `data` once, so never show a cached copy a refetch could not update.
  const { data, error } = useQuery<GeneralSettings>({ queryKey: [API], gcTime: 0, refetchOnWindowFocus: false })
  if (!data) return <div className="space-y-6">
    <PageHeader title="General" description="Identitas toko dan aturan dasar produk serta order." />
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
      : <p role="status">Memuat pengaturan…</p>}
  </div>
  return <GeneralForm initial={data} />
}

function GeneralForm({ initial }: { initial: GeneralSettings }) {
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  useUnsaved(dirty, busy)
  const { data: regions } = useQuery<RegionStatus>({ queryKey: ['/api/admin/shopkit/regions'] })
  const { data: district } = useQuery<District>({ queryKey: [`/api/admin/shopkit/regions/${form.storeDistrict}`], enabled: form.storeDistrict !== '', retry: false })
  const [postalCodes, setPostalCodes] = useState<string[] | null>(null)
  const codes = form.storeDistrict ? postalCodes ?? district?.postalCodes ?? [] : []

  const set = <K extends keyof GeneralSettings>(key: K) => (value: GeneralSettings[K]) => setForm((current) => ({ ...current, [key]: value }))
  const text = (key: 'storeName' | 'storeAddress' | 'storePostalCode' | 'storePhone' | 'invoicePrefix') =>
    ({ id: key, value: form[key], onChange: (event: { target: { value: string } }) => set(key)(event.target.value), 'aria-invalid': errors[key] ? true : undefined })

  const preview = useMemo(() => {
    const start = Number.isInteger(form.invoiceStart) && form.invoiceStart > 0 ? form.invoiceStart : 1
    return formatInvoice(form.invoiceFormat, form.invoicePrefix, localDate(Date.now(), form.timezone), start)
  }, [form.invoiceFormat, form.invoicePrefix, form.invoiceStart, form.timezone])

  async function save() {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const saved = await request<GeneralSettings>(API, 'PUT', form)
      setForm(saved); setBaseline(saved)
      updatePublicSettings({ 'site.title': saved.storeName, 'shopkit.preorder': saved.preorder, 'shopkit.poList': saved.poList, 'shopkit.reviews': saved.reviews, 'shopkit.variations': saved.variations })
      toast.success('Pengaturan tersimpan.')
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.')
    } finally { setBusy(false) }
  }

  return <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <PageHeader title="General" description="Identitas toko dan aturan dasar produk serta order."
      actions={<>
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </>} />
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    {errors.form && <Alert variant="destructive" role="alert"><AlertDescription>{errors.form}</AlertDescription></Alert>}
    <fieldset disabled={busy} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <Card><CardContent className="space-y-4">
          <Field id="storeName" label="Nama Toko" error={errors.storeName}><Input {...text('storeName')} required maxLength={80} /></Field>
          <Field id="timezone" label="Zona Waktu" error={errors.timezone}>
            <Select id="timezone" value={form.timezone} options={TIMEZONES} onChange={set('timezone')} invalid={!!errors.timezone} />
          </Field>
        </CardContent></Card>
        <Card>
          <CardHeader><CardTitle>Alamat</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Alamat asal pengiriman; tampil di invoice.</p>
            <Field id="storeAddress" label="Alamat" error={errors.storeAddress}><Textarea {...text('storeAddress')} maxLength={500} placeholder="Jl. Contoh No. 1, RT/RW, kelurahan" /></Field>
            <Field id="storeDistrict" label="Kecamatan" error={errors.storeDistrict}
              hint={form.storeDistrict || (regions && regions.counts.districts === 0) ? undefined : 'Ketik paling sedikit 3 huruf.'}>
              {regions && regions.counts.districts === 0
                ? <p className="text-sm text-muted-foreground">Data wilayah belum ada. <AdminLink className="text-primary underline" to="/admin/store/shipping">Sinkronkan di Pengiriman</AdminLink>.</p>
                : <DistrictPicker id="storeDistrict" value={form.storeDistrict} invalid={!!errors.storeDistrict}
                  onChange={(district) => {
                    setPostalCodes(district?.postalCodes ?? [])
                    setForm((current) => ({ ...current, storeDistrict: district?.code ?? '',
                      storePostalCode: district && !district.postalCodes.includes(current.storePostalCode) ? district.postalCodes[0] ?? '' : current.storePostalCode }))
                  }} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="storePostalCode" label="Kode Pos" error={errors.storePostalCode}>
                {codes.length > 0
                  ? <Select id="storePostalCode" value={form.storePostalCode} onChange={set('storePostalCode')} invalid={!!errors.storePostalCode}
                    options={[...(codes.includes(form.storePostalCode) || !form.storePostalCode ? [] : [{ value: form.storePostalCode, label: form.storePostalCode }]),
                      ...codes.map((code) => ({ value: code, label: code }))]} />
                  : <Input {...text('storePostalCode')} inputMode="numeric" maxLength={5} placeholder="12345" />}
              </Field>
              <Field id="storePhone" label="Telepon" error={errors.storePhone}><Input {...text('storePhone')} inputMode="tel" maxLength={30} placeholder="+62811…" /></Field>
            </div>
          </CardContent>
        </Card>
      </div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Fitur">
          <div className="flex items-start gap-2">
            <Checkbox id="variations" checked={form.variations} onCheckedChange={(checked) => set('variations')(checked === true)} />
            <div className="space-y-1">
              <Label htmlFor="variations" className="font-normal leading-snug">Variasi produk</Label>
              <p className="text-xs text-muted-foreground">Dimatikan: menyembunyikan tab Variasi untuk produk tanpa variasi dan kolom variasi di laporan/stok; variasi yang sudah ada tetap tersimpan.</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="preorder" checked={form.preorder} onCheckedChange={(checked) => set('preorder')(checked === true)} />
            <div className="space-y-1">
              <Label htmlFor="preorder" className="font-normal leading-snug">Pre Order</Label>
              <p className="text-xs text-muted-foreground">Jual produk yang belum ready stock, dibayar penuh di depan. Dimatikan: semua produk tampil sebagai ready stock; estimasi di produk tetap tersimpan.</p>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="poList" checked={form.poList} aria-invalid={!!errors.poList} aria-describedby={errors.poList ? 'poList-error' : undefined} onCheckedChange={(checked) => set('poList')(checked === true)} />
            <div className="space-y-1">
              <Label htmlFor="poList" className="font-normal leading-snug">PO List</Label>
              <p className="text-xs text-muted-foreground">Reseller mengisi jumlah dulu dan membayar menjelang barang siap. Perlu minimal satu grup reseller. Dimatikan: menu PO List hilang; datanya tetap tersimpan.</p>
              {errors.poList && <p id="poList-error" className="text-xs text-destructive">{errors.poList}</p>}
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="reviews" checked={form.reviews} onCheckedChange={(checked) => set('reviews')(checked === true)} />
            <div className="space-y-1">
              <Label htmlFor="reviews" className="font-normal leading-snug">Rating &amp; Review</Label>
              <p className="text-xs text-muted-foreground">Pembeli memberi bintang dan ulasan di halaman invoice setelah barang sampai. Dimatikan: bintang dan ulasan hilang dari toko; datanya tetap tersimpan.</p>
            </div>
          </div>
        </Side>
        <Side title="Pengaturan Produk">
          <div className="flex items-start gap-2">
            <Checkbox id="allowBackorder" checked={form.allowBackorder} onCheckedChange={(checked) => set('allowBackorder')(checked === true)} />
            <Label htmlFor="allowBackorder" className="font-normal leading-snug">Tetap bisa dibeli walau stok habis (Default)</Label>
          </div>
          <Field id="outOfStock" label="Setelah stok habis" error={errors.outOfStock}>
            <Select id="outOfStock" value={form.outOfStock} options={OUT_OF_STOCK} onChange={set('outOfStock')} />
          </Field>
        </Side>
        <Side title="Manajemen Order">
          <Field id="reduceStockOn" label="Kurangi stok ketika" error={errors.reduceStockOn}>
            <Select id="reduceStockOn" value={form.reduceStockOn} options={REDUCE_STOCK_ON} onChange={set('reduceStockOn')} />
          </Field>
          <div className="space-y-3">
            <Field id="expireAfter" label="Expired Setelah" error={errors.expireAfter} hint="Order belum dibayar.">
              <Select id="expireAfter" value={form.expireAfter} options={EXPIRE_AFTER} onChange={set('expireAfter')} />
            </Field>
            <Field id="expiryWarning" label="Peringatan Expired" error={errors.expiryWarning}>
              <Select id="expiryWarning" value={form.expiryWarning} options={EXPIRY_WARNING} onChange={set('expiryWarning')} invalid={!!errors.expiryWarning} />
            </Field>
          </div>
        </Side>
        <Side title="Nomor Invoice">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
            <Field id="invoicePrefix" label="Prefix" error={errors.invoicePrefix}><Input {...text('invoicePrefix')} maxLength={10} placeholder="TOKO_" /></Field>
            <Field id="invoiceFormat" label="Format" error={errors.invoiceFormat}>
              <Select id="invoiceFormat" value={form.invoiceFormat} options={INVOICE_FORMAT_OPTIONS} onChange={(value) => set('invoiceFormat')(value as InvoiceFormat)} />
            </Field>
          </div>
          <Field id="invoiceStart" label="Nomor mulai" error={errors.invoiceStart}>
            <Input id="invoiceStart" type="number" min={1} step={1} value={Number.isFinite(form.invoiceStart) ? form.invoiceStart : ''}
              aria-invalid={errors.invoiceStart ? true : undefined} onChange={(event) => set('invoiceStart')(event.target.valueAsNumber)} />
          </Field>
          <p className="text-xs text-muted-foreground">Contoh nomor order: <span className="font-mono text-foreground">#{preview}</span></p>
        </Side>
        <Side title="Order Belum Dibayar">
          <Field id="unpaidReminder" label="Kirim Pengingat (1)" error={errors.unpaidReminder} hint="Email ke pembeli setelah order dibuat.">
            <Select id="unpaidReminder" value={form.unpaidReminder} options={UNPAID_REMINDER} onChange={set('unpaidReminder')} />
          </Field>
        </Side>
      </div>
    </fieldset>
  </form>
}
