/** @jsxImportSource react */
// Pengaturan > Pembayaran: Transfer Bank (Manual) with accounts, instruksi, and kode unik; Bayar di Tempat.
import { Link } from 'react-router-dom'
import { currentAccess } from '../access-client'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import { rupiah } from '../format'
import { applyUniqueCode, BANKS, ONLINE_MIN, PAYMENT_LIMITS, UNIQUE_CODE_MODES, type BankAccount, type PaymentSettings, type PaymentSettingsView, type UniqueCodeMode } from '../payment'
import { Field, Select, Side } from './fields'
import { NumberInput } from './NumberInput'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

const API = '/api/admin/shopkit/payment'

export default function PaymentRoute() {
  const { data, error } = useQuery<PaymentSettingsView>({ queryKey: [API], gcTime: 0, refetchOnWindowFocus: false })
  if (!data) return <div className="space-y-6">
    <PageHeader title="Pembayaran" description="Cara pembeli membayar pesanan." />
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
      : <p role="status">Memuat pengaturan…</p>}
  </div>
  return <PaymentForm initial={data} />
}

type Form = Omit<PaymentSettingsView, 'uniqueCodeMax'> & { uniqueCodeMax: number | null }
const blank: BankAccount = { id: null, bank: '', name: '', number: '' }

function PaymentForm({ initial }: { initial: PaymentSettingsView }) {
  const [form, setForm] = useState<Form>(initial)
  const [baseline, setBaseline] = useState<Form>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  useUnsaved(dirty, busy)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }))
  const setAccount = (i: number, patch: Partial<BankAccount>) => set('accounts', form.accounts.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const move = (i: number, by: number) => { const next = [...form.accounts]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; set('accounts', next) }
  const example = applyUniqueCode(150_000, Math.min(123, form.uniqueCodeMax ?? 123), form.uniqueCode)

  async function save() {
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const saved = await request<PaymentSettingsView>(API, 'PUT', form)
      setForm(saved); setBaseline(saved)
      toast.success('Pengaturan pembayaran tersimpan.')
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.')
    } finally { setBusy(false) }
  }

  return <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save() }}>
    <PageHeader title="Pembayaran" description="Cara pembeli membayar pesanan."
      actions={<>
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </>} />
    <SectionNav label="Pengaturan" links={SETTINGS_LINKS} />
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div className="space-y-1.5"><CardTitle>Transfer Bank (Manual)</CardTitle><CardDescription>Pembeli transfer ke rekening toko, lalu mengirim konfirmasi pembayaran.</CardDescription></div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.bankTransfer} onCheckedChange={(on) => set('bankTransfer', on)} aria-label="Transfer Bank aktif" />Aktif</label>
          </CardHeader>
          <CardContent className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Rekening</legend>
              {form.accounts.length === 0 && <p className="text-sm text-muted-foreground">Belum ada rekening.</p>}
              <ul className="space-y-2">{form.accounts.map((account, i) => <li key={account.id ?? `new-${i}`} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <Input aria-label={`Bank rekening ke-${i + 1}`} list="shopkit-banks" placeholder="Bank" maxLength={PAYMENT_LIMITS.bank} value={account.bank} onChange={(e) => setAccount(i, { bank: e.target.value })} />
                <Input aria-label={`Nomor rekening ke-${i + 1}`} placeholder="Nomor rekening" inputMode="numeric" maxLength={PAYMENT_LIMITS.number} value={account.number} onChange={(e) => setAccount(i, { number: e.target.value })} />
                <Input aria-label={`Nama pemilik rekening ke-${i + 1}`} placeholder="Atas nama" maxLength={PAYMENT_LIMITS.name} value={account.name} onChange={(e) => setAccount(i, { name: e.target.value })} />
                <div className="flex items-center justify-end">
                  <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Naikkan" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Turunkan" disabled={i === form.accounts.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus rekening ke-${i + 1}`} onClick={() => set('accounts', form.accounts.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              </li>)}</ul>
              <datalist id="shopkit-banks">{BANKS.map((bank) => <option key={bank} value={bank} />)}</datalist>
              {errors.accounts && <p className="text-sm text-destructive" role="alert">{errors.accounts}</p>}
              <Button type="button" variant="outline" size="sm" disabled={form.accounts.length >= PAYMENT_LIMITS.accounts}
                onClick={() => set('accounts', [...form.accounts, { ...blank, name: form.accounts[0]?.name ?? '' }])}><Plus />Tambah Rekening</Button>
            </fieldset>
            <Field id="instructions" label="Instruksi" error={errors.instructions} hint="Tampil di halaman invoice, di bawah daftar rekening.">
              <Textarea id="instructions" rows={3} maxLength={PAYMENT_LIMITS.instructions} value={form.instructions} placeholder="mis. Transfer sesuai total sampai 3 digit terakhir agar pembayaran cepat dicek."
                onChange={(e) => set('instructions', e.target.value)} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div className="space-y-1.5"><CardTitle>Pembayaran Online (Duitku)</CardTitle><CardDescription>QRIS, virtual account, dan e-wallet. Order jadi Terbayar sendiri setelah dibayar.</CardDescription></div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.online} onCheckedChange={(on) => set('online', on)} aria-label="Pembayaran Online aktif" />Aktif</label>
          </CardHeader>
          {form.online && <CardContent><OnlineSetup mode={form.duitku} /></CardContent>}
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div className="space-y-1.5"><CardTitle>Bayar di Tempat</CardTitle><CardDescription>Pembeli membayar saat barang diantar kurir toko atau saat diambil di toko.</CardDescription></div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={form.cod} onCheckedChange={(on) => set('cod', on)} aria-label="Bayar di Tempat aktif" />Aktif</label>
          </CardHeader>
          {form.cod && <CardContent>
            <Field id="codNote" label="Catatan" error={errors.codNote} hint="Tampil di checkout saat metode ini dipilih.">
              <Input id="codNote" maxLength={PAYMENT_LIMITS.codNote} value={form.codNote} placeholder="mis. Siapkan uang pas." onChange={(e) => set('codNote', e.target.value)} />
            </Field>
          </CardContent>}
        </Card>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Kode Unik">
          <p className="text-sm text-muted-foreground">Angka kecil yang membuat total tiap pesanan berbeda, supaya transfer mudah dicocokkan dengan mutasi rekening.</p>
          <Field id="uniqueCode" label="Cara" error={errors.uniqueCode}>
            <Select id="uniqueCode" value={form.uniqueCode} options={UNIQUE_CODE_MODES} onChange={(v) => set('uniqueCode', v as UniqueCodeMode)} />
          </Field>
          {form.uniqueCode !== 'off' && <Field id="uniqueCodeMax" label="Nilai maksimal" error={errors.uniqueCodeMax} hint="Kode diambil acak dari 1 sampai nilai ini, tidak sama dengan pesanan lain yang belum dibayar.">
            <NumberInput id="uniqueCodeMax" value={form.uniqueCodeMax} onChange={(v) => set('uniqueCodeMax', v)} />
          </Field>}
          <p className="rounded-md bg-muted px-3 py-2 text-sm">Contoh: total {rupiah(150_000)} → <span className="font-semibold">{rupiah(example.total)}</span></p>
        </Side>
      </aside>
    </div>
  </form>
}

/** Whether Duitku is set up (its key is on Integrasi & Sistem, full access only), and a live test of it. */
function OnlineSetup({ mode }: { mode: PaymentSettingsView['duitku'] }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const settings = currentAccess().full ? <Link to="/admin/settings" className="underline">Integrasi &amp; Sistem</Link> : 'Integrasi & Sistem (staf dengan akses penuh)'
  if (!mode) return <Alert><AlertDescription><p>Belum tampil di checkout. Isi merchant code dan API key Duitku di {settings}, bagian Pembayaran Online (Duitku).</p></AlertDescription></Alert>
  return <div className="space-y-3 text-sm">
    <p>{mode === 'sandbox' ? 'Mode sandbox: pembayaran hanya simulasi, jangan dipakai untuk pembeli sungguhan.' : 'Mode produksi: pembayaran memakai uang sungguhan.'} Ubah di {settings}.</p>
    <p className="text-muted-foreground">Order di bawah {rupiah(ONLINE_MIN)} tidak bisa dibayar online. Biaya Duitku per transaksi dipotong dari dana yang Anda terima.</p>
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={async () => {
      setBusy(true); setResult(null)
      try { setResult(await request<{ ok: boolean; message: string }>(`${API}/test`, 'POST')) }
      catch (error) { setResult({ ok: false, message: error instanceof Error ? error.message : 'Gagal menguji koneksi.' }) } finally { setBusy(false) }
    }}>{busy ? 'Menguji…' : 'Uji Koneksi'}</Button>
    {result && <p role="status" className={result.ok ? 'text-emerald-700' : 'text-destructive'}>{result.message}</p>}
  </div>
}
