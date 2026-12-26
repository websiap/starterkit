/** @jsxImportSource react */
// Apps > Google Merchant (`/admin/app/googleShopping`): the product feed's address, what it holds and leaves out, and the
// code that proves to Google the store is the seller's.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import { allowed } from '../access-client'
import { FEED_LIMIT, LEFT_OUT, type FeedReport, type FeedSettings } from '../feed'
import { Field, Side } from './fields'
import { APP_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/feed'
const DESCRIPTION = 'Kirim daftar produk toko ke Google Merchant Center, katalog Meta, dan katalog TikTok lewat satu alamat.'
const count = (n: number) => n.toLocaleString('id-ID')

export default function GoogleMerchant() {
  const { data, error } = useQuery<FeedSettings & FeedReport>({ queryKey: [API], gcTime: 0, refetchOnWindowFocus: false })
  if (!data) return <div className="space-y-6">
    <PageHeader title="Google Merchant" description={DESCRIPTION} />
    <SectionNav links={APP_LINKS} label="Apps" />
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert> : <p role="status">Menyiapkan feed…</p>}
  </div>
  return <Form initial={data} report={data} />
}

function Form({ initial, report }: { initial: FeedSettings; report: FeedReport }) {
  const [saved, setSaved] = useState(initial)
  const [on, setOn] = useState(initial.on)
  const [verification, setVerification] = useState(initial.verification)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const dirty = on !== saved.on || verification !== saved.verification
  useUnsaved(dirty, busy)

  async function send(action: () => Promise<FeedSettings>, done: string) {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const next = await action()
      setSaved(next); setRenewing(false)
      toast.success(done)
      return next
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.')
    } finally { setBusy(false) }
  }
  async function save() {
    const next = await send(() => request<FeedSettings>(API, 'PUT', { on, verification }), 'Pengaturan Google Merchant tersimpan.')
    if (next) { setOn(next.on); setVerification(next.verification) }
  }
  const address = saved.token ? `${location.origin}/feed/${saved.token}.xml` : ''

  return <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <PageHeader title="Google Merchant" description={DESCRIPTION}
      actions={<>
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </>} />
    <SectionNav links={APP_LINKS} label="Apps" />
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader><CardTitle>Feed produk</CardTitle><CardDescription>Isinya mengikuti produk toko: nama, harga, gambar, dan ketersediaan.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            <label className="flex items-center gap-2.5 text-sm font-medium"><Checkbox checked={on} onCheckedChange={(v) => setOn(v === true)} />Aktif</label>
            {address ? <div className="space-y-2">
              <p className="text-sm font-medium">Alamat feed</p>
              <p data-testid="feed-address" className="break-all rounded-md border bg-muted/50 p-3 font-mono text-xs">{address}</p>
              {!saved.on && <p className="text-xs text-amber-700 dark:text-amber-400">Feed sedang mati, jadi alamat ini belum bisa dibuka.</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void navigator.clipboard.writeText(address).then(() => toast.success('Alamat feed disalin.'), () => toast.error('Alamat tidak bisa disalin. Pilih teksnya, lalu salin sendiri.'))}><Copy />Copy Teks</Button>
                {saved.on && <Button variant="outline" asChild><a href={address} target="_blank" rel="noopener noreferrer"><ExternalLink />Buka</a></Button>}
                <Button type="button" variant="outline" onClick={() => setRenewing(true)}><RefreshCw />Buat alamat baru</Button>
              </div>
              <p className="text-xs text-muted-foreground">Siapa pun yang tahu alamat ini bisa membaca feed. Kalau tersebar, buat alamat baru.</p>
            </div> : <p className="text-sm text-muted-foreground">Alamat feed muncul di sini setelah feed diaktifkan dan disimpan.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Isi feed</CardTitle><CardDescription>Produk dengan variasi menjadi satu barang per kombinasi yang punya harga.</CardDescription></CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p><span className="text-2xl font-semibold tabular-nums">{count(report.items)}</span> barang</p>
            {report.more && <Alert><AlertDescription>Feed memuat paling banyak {count(FEED_LIMIT)} barang, mulai dari produk terbaru. Sisanya tidak ikut.</AlertDescription></Alert>}
            {report.left.length > 0 && <div className="space-y-2">
              <p className="font-medium">Tidak ikut</p>
              <ul className="divide-y rounded-lg border">{report.left.map((group) => <li key={group.reason}><details>
                <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 hover:bg-muted"><span>{LEFT_OUT[group.reason]}</span><span className="tabular-nums text-muted-foreground">{count(group.count)}</span></summary>
                <ul className="space-y-1 px-3 pb-3 text-muted-foreground">
                  {group.products.map((p) => <li key={p.code} className="break-words">{group.reason !== 'bundle' && allowed('product.view') ? <Link to={`/admin/product/edit/${p.code}`} className="hover:text-foreground hover:underline">{p.name}</Link> : p.name}</li>)}
                  {group.count > group.products.length && <li>dan {count(group.count - group.products.length)} lainnya</li>}
                </ul>
              </details></li>)}</ul>
            </div>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Verifikasi toko</CardTitle><CardDescription>Merchant Center meminta bukti bahwa toko ini milik Anda.</CardDescription></CardHeader>
          <CardContent><Field id="verification" label="Kode verifikasi Google" error={errors.verification} hint="Pilih cara Tag HTML di Google, lalu tempel kode atau seluruh tag <meta>-nya. Kode dipasang di halaman depan toko.">
            <Input id="verification" value={verification} maxLength={300} autoComplete="off" spellCheck={false} aria-invalid={!!errors.verification || undefined} aria-describedby={errors.verification ? 'verification-error' : undefined}
              onChange={(event) => { setVerification(event.target.value); setErrors({}) }} />
          </Field></CardContent>
        </Card>
      </div>
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Cara memakai">
          <p className="text-sm text-muted-foreground">Di Merchant Center, tambahkan produk dari file, lalu isi alamat feed dan jadwalkan pengambilan harian. Meta dan TikTok menerima alamat yang sama sebagai sumber data terjadwal di katalognya.</p>
        </Side>
        <Side title="Harga dan stok">
          <p className="text-sm text-muted-foreground">Harga reseller, harga modal, SKU, dan jumlah stok tidak pernah ada di feed. Produk dengan Jumlah Minimal memakai total harga minimalnya, seperti yang diminta Google.</p>
          <p className="text-sm text-muted-foreground">Perubahan produk langsung masuk. Stok yang habis karena order bisa terlambat sampai satu jam.</p>
        </Side>
      </aside>
    </div>
    <ConfirmDialog open={renewing} onOpenChange={setRenewing} title="Buat alamat baru?" destructive confirmLabel="Ganti alamat"
      description="Alamat lama langsung mati. Ganti juga alamatnya di Google, Meta, dan TikTok, atau katalog di sana berhenti diperbarui."
      onConfirm={async () => { await send(() => request<FeedSettings>(`${API}/token`, 'POST', {}), 'Alamat feed diganti.') }} />
  </form>
}
