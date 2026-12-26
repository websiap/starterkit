/** @jsxImportSource react */
// Apps > Pelacakan (`/admin/app/tracking`): one id per service, and whether visitors are asked first.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import { TRACKING_MODES, type Tracking, type TrackingMode } from '../tracking'
import { Field, Side } from './fields'
import { APP_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/tracking'
const DESCRIPTION = 'Ukur iklan dan kunjungan toko dengan Facebook Pixel, Tiktok Pixel, dan Google Analytics.'
const IDS = [
  { key: 'meta', label: 'Facebook Pixel ID', placeholder: 'mis. 1234567890123456', hint: 'Meta Events Manager > Sumber Data, angka di bawah nama pixel.' },
  { key: 'tiktok', label: 'Tiktok Pixel ID', placeholder: 'mis. C4A1B2C3D4E5F6G7H8J0', hint: 'TikTok Ads Manager > Tools > Events > Web Events.' },
  { key: 'google', label: 'Google Analytics ID', placeholder: 'mis. G-ABC123DEF4', hint: 'Google Analytics 4 > Admin > Aliran data, ID Pengukuran.' },
] as const
const MODE_HINTS: Record<TrackingMode, string> = {
  ask: 'Tidak ada yang dikirim ke Meta, TikTok, atau Google sebelum pengunjung menekan Izinkan.',
  direct: 'Pelacakan jalan sejak halaman dibuka. Pengunjung tetap bisa menolak lewat "Pengaturan privasi" di bagian bawah toko.',
}

export default function TrackingSettings() {
  const { data, error } = useQuery<Tracking>({ queryKey: [API], gcTime: 0, refetchOnWindowFocus: false })
  if (!data) return <div className="space-y-6">
    <PageHeader title="Pelacakan" description={DESCRIPTION} />
    <SectionNav links={APP_LINKS} label="Apps" />
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert> : <p role="status">Memuat pengaturan…</p>}
  </div>
  return <Form initial={data} />
}

function Form({ initial }: { initial: Tracking }) {
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  useUnsaved(dirty, busy)
  const set = <K extends keyof Tracking>(key: K, value: Tracking[K]) => { setForm((current) => ({ ...current, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }

  async function save() {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const saved = await request<Tracking>(API, 'PUT', form)
      setForm(saved); setBaseline(saved)
      toast.success('Pengaturan pelacakan tersimpan.', { description: 'Tampil di toko dalam beberapa menit.' })
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.')
    } finally { setBusy(false) }
  }

  return <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <PageHeader title="Pelacakan" description={DESCRIPTION}
      actions={<>
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </>} />
    <SectionNav links={APP_LINKS} label="Apps" />
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader><CardTitle>ID layanan</CardTitle><CardDescription>Isi yang Anda pakai saja. ID-nya, bukan potongan skrip.</CardDescription></CardHeader>
          <CardContent className="space-y-5">{IDS.map(({ key, label, placeholder, hint }) => <Field key={key} id={key} label={label} error={errors[key]} hint={hint}>
            <Input id={key} value={form[key]} placeholder={placeholder} maxLength={40} autoComplete="off" spellCheck={false} aria-invalid={!!errors[key] || undefined} aria-describedby={errors[key] ? `${key}-error` : undefined}
              onChange={(event) => set(key, event.target.value)} />
          </Field>)}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Kapan pelacakan dimulai</CardTitle></CardHeader>
          <CardContent><fieldset className="space-y-1">
            <legend className="sr-only">Kapan pelacakan dimulai</legend>
            {(Object.keys(TRACKING_MODES) as TrackingMode[]).map((mode) => <label key={mode} className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-2 text-sm hover:bg-muted">
              <input type="radio" name="mode" value={mode} checked={form.mode === mode} onChange={() => set('mode', mode)} className="mt-0.5 size-4 accent-primary" />
              <span><span className="block font-medium">{TRACKING_MODES[mode]}</span><span className="block text-muted-foreground">{MODE_HINTS[mode]}</span></span>
            </label>)}
          </fieldset></CardContent>
        </Card>
      </div>
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Angka pembelian">
          <p className="text-sm text-muted-foreground">Purchase terhitung sekali per order, saat pembeli membuka invoice setelah mengirim Konfirmasi Pembayaran, setelah order Terbayar, atau saat memilih Bayar di Tempat.</p>
          <p className="text-sm text-muted-foreground">Angkanya tidak akan sama dengan Laporan Penjualan: pengunjung bisa menolak, dan order yang belakangan ditolak atau direfund tetap terhitung. Order dari staf tidak dihitung.</p>
        </Side>
        <Side title="Data pembeli">
          <p className="text-sm text-muted-foreground">Toko tidak pernah mengirim nama, email, telepon, alamat, atau nomor order. Halaman invoice dan akun tidak memuat pelacakan, dan di Checkout pelacakan berjalan terpisah dari formulir pembeli.</p>
          <p className="text-sm text-muted-foreground">Biarkan "Automatic Advanced Matching" mati di Meta dan TikTok. Fitur itu mencari email dan telepon di halaman, dan toko ini tidak memberikannya.</p>
        </Side>
      </aside>
    </div>
  </form>
}
