/** @jsxImportSource react */
// /admin/settings/payment (SPEC 9): Duitku (its keys are the settings section `kios-duitku`, saved through the settings
// API, which encrypts the key), bank accounts, the unique code, and how long an unpaid order waits. Selling needs email: until it is set up the page says so, with a link to Pengaturan.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import { BANKS, ONLINE_MIN, PAYMENT_LIMITS, type BankAccount, type PaymentSettingsView } from '../order'
import { rp } from '../product'

const API = '/api/admin/kios/pembayaran'
type Duitku = { online: boolean; merchantCode: string; mode: 'sandbox' | 'production'; apiKey: string }
type Form = { accounts: BankAccount[]; uniqueCode: boolean; expiryHours: string; duitku: Duitku }
const formOf = (s: PaymentSettingsView): Form => ({ accounts: s.accounts, uniqueCode: s.uniqueCode, expiryHours: String(s.expiryHours),
  duitku: { online: s.duitku.online, merchantCode: s.duitku.merchantCode, mode: s.duitku.mode, apiKey: '' } })

export default function Pembayaran() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['kios-payment'], queryFn: () => request<PaymentSettingsView>(API) })
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  useEffect(() => { if (query.data && !form) setForm(formOf(query.data)) }, [query.data, form])
  const saved = query.data ? JSON.stringify(formOf(query.data)) : ''
  const dirty = !!form && JSON.stringify(form) !== saved
  useUnsaved(dirty, busy)

  if (!form || !query.data) return <div className="space-y-6"><PageHeader title="Pembayaran" />
    {query.error ? <Alert variant="destructive" role="alert"><AlertDescription>{query.error.message}</AlertDescription></Alert> : <Skeleton className="h-64 max-w-2xl" />}
  </div>
  const update = (changes: Partial<Form>) => setForm({ ...form, ...changes })
  const account = (i: number, changes: Partial<BankAccount>) => update({ accounts: form.accounts.map((a, j) => (i === j ? { ...a, ...changes } : a)) })
  const duitku = (changes: Partial<Duitku>) => update({ duitku: { ...form.duitku, ...changes } })
  const view = query.data.duitku

  async function test() {
    setTesting(true)
    try {
      const result = await request<{ ok: boolean; message: string }>(`${API}/tes`, 'POST')
      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menguji koneksi.') }
    finally { setTesting(false) }
  }

  async function save() {
    setBusy(true)
    try {
      const d = form!.duitku, before = formOf(query.data!).duitku
      if (JSON.stringify(d) !== JSON.stringify(before)) {
        await request('/api/admin/settings/kios-duitku', 'PUT', { changes: {
          'kios.online': d.online, 'kios.duitkuMerchantCode': d.merchantCode.trim(), 'kios.duitkuMode': d.mode, ...(d.apiKey.trim() ? { 'kios.duitkuApiKey': d.apiKey.trim() } : {}),
        } })
      }
      const { accounts, uniqueCode, expiryHours } = form!
      const next = await request<PaymentSettingsView>(API, 'PUT', { accounts, uniqueCode, expiryHours: Number(expiryHours) })
      client.setQueryData(['kios-payment'], next)
      setForm(formOf(next))
      toast.success('Pengaturan pembayaran disimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Pembayaran" description="Uang masuk langsung ke akun Duitku atau rekening Anda." />
    {!query.data.mailReady && <Alert className="max-w-2xl">
      <AlertTitle>Toko belum menerima pesanan</AlertTitle>
      <AlertDescription><p>Atur pengiriman email di <Link className="underline" to="/admin/settings">Pengaturan &gt; Email (SMTP)</Link> lebih dulu: pembeli menerima tautan pesanan dan produk lewat email.</p></AlertDescription>
    </Alert>}
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Duitku (otomatis)</CardTitle>
        <CardDescription>QRIS, virtual account, dan e-wallet lewat akun Duitku Anda. Pesanan lunas sendiri setelah Duitku menjawab bahwa pembayaran diterima.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={form.duitku.online} onCheckedChange={(v) => duitku({ online: v === true })} />
          <span>Terima pembayaran online<span className="block text-xs text-muted-foreground">Ditawarkan di checkout untuk total minimal {rp(ONLINE_MIN)}.</span></span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="duitku-code">Merchant code</Label>
            <Input id="duitku-code" value={form.duitku.merchantCode} maxLength={20} autoComplete="off" onChange={(e) => duitku({ merchantCode: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="duitku-mode">Mode</Label>
            <select id="duitku-mode" className="h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={form.duitku.mode}
              onChange={(e) => duitku({ mode: e.target.value as Duitku['mode'] })}>
              <option value="sandbox">Sandbox (uji coba)</option><option value="production">Produksi (uang sungguhan)</option>
            </select></div>
        </div>
        <div className="space-y-2"><Label htmlFor="duitku-key">API key</Label>
          <Input id="duitku-key" type="password" autoComplete="new-password" value={form.duitku.apiKey} maxLength={128}
            placeholder={view.keySaved ? 'Tersimpan. Isi untuk mengganti.' : 'Belum diisi'} onChange={(e) => duitku({ apiKey: e.target.value })} />
          <p className="text-xs text-muted-foreground">Disimpan terenkripsi. Mengganti merchant code menghapus API key yang tersimpan.</p></div>
        {form.duitku.online && !view.ready && !dirty && <p className="text-sm text-warning">Isi merchant code dan API key agar pembayaran online muncul di checkout.</p>}
        <Button variant="outline" disabled={!view.ready || dirty || testing} onClick={() => void test()}>{testing && <Loader2 className="animate-spin" />}Uji koneksi</Button>
        <p className="text-xs text-muted-foreground">Alamat callback di dasbor Duitku: <code className="break-all">{location.origin}/api/webhook/duitku</code></p>
      </CardContent>
    </Card>
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Transfer bank</CardTitle>
        <CardDescription>Pembeli transfer ke rekening pertama, lalu menekan "Sudah Transfer". Anda mengonfirmasi di menu Pesanan.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {form.accounts.map((a, i) => <div key={a.id ?? `new-${i}`} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[8rem_1fr_1fr_auto]">
          <Input aria-label="Bank" list="kios-banks" placeholder="Bank" value={a.bank} maxLength={PAYMENT_LIMITS.bank} onChange={(e) => account(i, { bank: e.target.value })} />
          <Input aria-label="Nomor rekening" placeholder="Nomor rekening" inputMode="numeric" value={a.number} maxLength={PAYMENT_LIMITS.number} onChange={(e) => account(i, { number: e.target.value })} />
          <Input aria-label="Nama pemilik" placeholder="Nama pemilik" value={a.name} maxLength={PAYMENT_LIMITS.name} onChange={(e) => account(i, { name: e.target.value })} />
          <Button variant="ghost" size="icon" aria-label="Hapus rekening" onClick={() => update({ accounts: form.accounts.filter((_, j) => j !== i) })}><Trash2 /></Button>
        </div>)}
        <datalist id="kios-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        {!form.accounts.length && <p className="text-sm text-muted-foreground">Belum ada rekening. Tanpa rekening, produk berbayar belum bisa dibeli.</p>}
        <Button variant="outline" disabled={form.accounts.length >= PAYMENT_LIMITS.accounts}
          onClick={() => update({ accounts: [...form.accounts, { id: null, bank: '', number: '', name: '' }] })}><Plus />Tambah rekening</Button>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={form.uniqueCode} onCheckedChange={(v) => update({ uniqueCode: v === true })} />
          <span>Tambahkan kode unik (1 sampai 999) pada total transfer<span className="block text-xs text-muted-foreground">Nominal yang berbeda memudahkan mencocokkan mutasi dengan pesanan.</span></span>
        </label>
      </CardContent>
    </Card>
    <Card className="max-w-2xl">
      <CardHeader><CardTitle>Batas waktu bayar</CardTitle><CardDescription>Pesanan yang belum dibayar dibatalkan otomatis dan stoknya kembali. Pesanan yang sudah dilaporkan transfer tidak kedaluwarsa.</CardDescription></CardHeader>
      <CardContent className="space-y-2">
        <Label htmlFor="expiry">Kedaluwarsa setelah (jam)</Label>
        <Input id="expiry" type="number" min={1} max={168} className="w-32" value={form.expiryHours} onChange={(e) => update({ expiryHours: e.target.value })} />
        <p className="text-xs text-muted-foreground">1 jam sampai 7 hari (168 jam).</p>
      </CardContent>
    </Card>
    <div className="flex max-w-2xl justify-end gap-2">
      <Button variant="outline" disabled={!dirty || busy} onClick={() => setForm(formOf(query.data!))}>Batal</Button>
      <Button disabled={!dirty || busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
    </div>
  </div>
}
