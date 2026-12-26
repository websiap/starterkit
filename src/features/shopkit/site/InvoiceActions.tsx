/** @jsxImportSource react */
// The invoice page's actions: Konfirmasi Pembayaran (with an optional proof image), Batalkan Pesanan, Minta Refund.
import { checkPayment, openPayment } from './online'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { compressImage } from '../image'
import { REFUND_REASON_MAX, type StoreInvoice } from '../order'
import { BANKS } from '../payment'

export type InvoiceIsland = Pick<StoreInvoice, 'number' | 'can' | 'accounts' | 'total' | 'name' | 'reviews' | 'count'> & { secret: string; today: string
  /** The buyer just came back from Duitku's page. */
  returned: boolean }

type Answer = { ok?: true; error?: string; errors?: Record<string, string> }
const done = (message: string) => { toast.success(message); setTimeout(() => window.location.reload(), 700) }

export function InvoiceActions({ data }: { data: InvoiceIsland }) {
  const [open, setOpen] = useState<'report' | 'cancel' | 'refund' | null>(null)
  if (!data.can.pay && !data.can.report && !data.can.cancel && !data.can.refund) return null
  return <div className="space-y-3">
    {data.can.pay && <PayOnline data={data} />}
    <div className="flex flex-wrap gap-2">
      {data.can.report && <Button size="lg" className="h-11 flex-1 sm:flex-none" variant={open === 'report' ? 'secondary' : 'default'} onClick={() => setOpen(open === 'report' ? null : 'report')}>Konfirmasi Pembayaran</Button>}
      {data.can.refund && <Button size="lg" variant="outline" className="h-11" onClick={() => setOpen(open === 'refund' ? null : 'refund')}>Minta Refund</Button>}
      {data.can.cancel && <Button size="lg" variant="ghost" className="h-11 text-destructive hover:text-destructive" onClick={() => setOpen(open === 'cancel' ? null : 'cancel')}>Batalkan Pesanan</Button>}
    </div>
    {open === 'report' && <ReportForm data={data} onClose={() => setOpen(null)} />}
    {open === 'cancel' && <CancelBox data={data} onClose={() => setOpen(null)} />}
    {open === 'refund' && <RefundForm data={data} onClose={() => setOpen(null)} />}
  </div>
}

/** Bayar Sekarang opens Duitku's page. Back from it, the page asks a few times whether the payment arrived, then reloads. */
function PayOnline({ data }: { data: InvoiceIsland }) {
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(data.returned)
  const paid = () => { const url = new URL(window.location.href); url.search = `?s=${encodeURIComponent(data.secret)}`; window.location.replace(url) }

  useEffect(() => {
    if (!data.returned) return
    let stop = false
    void (async () => {
      for (let i = 0; i < 5 && !stop; i++) {
        if (await checkPayment(data.number, data.secret).catch(() => false)) return paid()
        await new Promise((r) => setTimeout(r, 4000))
      }
      if (!stop) setChecking(false)
    })()
    return () => { stop = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function pay() {
    setBusy(true)
    try { window.location.href = await openPayment(data.number, data.secret) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal membuka halaman pembayaran.'); setBusy(false) }
  }
  async function check() {
    setChecking(true)
    try { if (await checkPayment(data.number, data.secret)) return paid(); toast.info('Pembayaran belum kami terima. Kalau baru saja membayar, tunggu sebentar lalu cek lagi.') }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengecek status.') }
    setChecking(false)
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Button size="lg" className="h-11 flex-1 sm:flex-none" disabled={busy} onClick={() => void pay()}>{busy && <Loader2 className="animate-spin" />}Bayar Sekarang</Button>
      <Button size="lg" variant="outline" className="h-11" disabled={checking} onClick={() => void check()}>{checking && <Loader2 className="animate-spin" />}Cek Status</Button>
    </div>
    {checking && <p role="status" className="text-sm text-muted-foreground">Mengecek pembayaranmu…</p>}
  </div>
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-4 rounded-xl border bg-card p-5"><h2 className="font-semibold">{title}</h2>{children}</section>
}
function F({ id, label, error, hint, children, className }: { id: string; label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return <div className={cn('space-y-1.5', className)}><Label htmlFor={id}>{label}</Label>{children}
    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

function ReportForm({ data, onClose }: { data: InvoiceIsland; onClose: () => void }) {
  const [form, setForm] = useState({ transferDate: data.today, accountId: data.accounts.length === 1 ? String(data.accounts[0]!.id) : '', fromBank: '', fromName: '', amount: data.total ? String(data.total) : '' })
  const [proof, setProof] = useState<File | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const set = (key: keyof typeof form, value: string) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }

  async function send() {
    setBusy(true); setErrors({})
    try {
      const body = new FormData()
      for (const [key, value] of Object.entries({ ...form, secret: data.secret })) body.append(key, value)
      if (proof) { const blob = await compressImage(proof); body.append('file', blob, blob.type === 'image/webp' ? 'bukti.webp' : 'bukti.jpg') }
      const response = await fetch(`/api/shopkit/invoice/${encodeURIComponent(data.number)}/payment`, { method: 'POST', body })
      const answer = await response.json().catch(() => ({})) as Answer
      if (response.ok) return done('Konfirmasi pembayaran terkirim.')
      if (answer.errors) { setErrors(answer.errors); toast.error('Periksa isian yang ditandai.') } else toast.error(answer.error ?? 'Gagal mengirim konfirmasi.')
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengirim konfirmasi.') } finally { setBusy(false) }
  }

  return <Panel title="Konfirmasi Pembayaran">
    <div className="grid gap-4 sm:grid-cols-2">
      <F id="transferDate" label="Tanggal transfer" error={errors.transferDate}><Input id="transferDate" type="date" max={data.today} value={form.transferDate} onChange={(e) => set('transferDate', e.target.value)} /></F>
      <F id="amount" label="Jumlah yang ditransfer" error={errors.amount}><Input id="amount" inputMode="numeric" value={form.amount} onChange={(e) => set('amount', e.target.value.replace(/\D/g, ''))} /></F>
      <F id="accountId" label="Ditransfer ke" error={errors.accountId} className="sm:col-span-2">
        <select id="accountId" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs" value={form.accountId} onChange={(e) => set('accountId', e.target.value)}>
          <option value="">Pilih rekening toko</option>
          {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.bank} · {a.number} · a.n. {a.name}</option>)}
        </select>
      </F>
      <F id="fromBank" label="Bank asal" error={errors.fromBank}><Input id="fromBank" list="shopkit-banks" placeholder="mis. BRI" maxLength={40} value={form.fromBank} onChange={(e) => set('fromBank', e.target.value)} /></F>
      <F id="fromName" label="Nama pemilik rekening" error={errors.fromName}><Input id="fromName" maxLength={80} value={form.fromName} onChange={(e) => set('fromName', e.target.value)} /></F>
      <datalist id="shopkit-banks">{BANKS.map((bank) => <option key={bank} value={bank} />)}</datalist>
      <F id="proof" label="Bukti transfer (opsional)" className="sm:col-span-2" hint="Foto atau tangkapan layar bukti transfer.">
        <input ref={input} id="proof" type="file" accept="image/*" hidden onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
        {proof
          ? <div className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"><span className="flex-1 truncate">{proof.name}</span>
            <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Hapus bukti" onClick={() => { setProof(null); if (input.current) input.current.value = '' }}><X /></Button></div>
          : <Button type="button" variant="outline" onClick={() => input.current?.click()}><ImagePlus />Pilih gambar</Button>}
      </F>
    </div>
    <div className="flex gap-2">
      <Button size="lg" disabled={busy} onClick={() => void send()}>{busy && <Loader2 className="animate-spin" />}Kirim Konfirmasi</Button>
      <Button size="lg" variant="ghost" onClick={onClose}>Batal</Button>
    </div>
  </Panel>
}

async function post(path: string, body: Record<string, unknown>): Promise<{ ok: boolean; answer: Answer }> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: response.ok, answer: await response.json().catch(() => ({})) as Answer }
}

function CancelBox({ data, onClose }: { data: InvoiceIsland; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  async function cancel() {
    setBusy(true)
    try {
      const { ok, answer } = await post(`/api/shopkit/invoice/${encodeURIComponent(data.number)}/cancel`, { secret: data.secret })
      if (ok) return done('Pesanan dibatalkan.')
      toast.error(answer.error ?? 'Gagal membatalkan pesanan.')
    } finally { setBusy(false) }
  }
  return <Panel title="Batalkan pesanan ini?">
    <p className="text-sm text-muted-foreground">Pesanan yang dibatalkan tidak bisa dilanjutkan lagi. Kalau ingin membeli, buat pesanan baru.</p>
    <div className="flex gap-2">
      <Button variant="destructive" size="lg" disabled={busy} onClick={() => void cancel()}>{busy && <Loader2 className="animate-spin" />}Ya, Batalkan</Button>
      <Button variant="ghost" size="lg" onClick={onClose}>Tidak</Button>
    </div>
  </Panel>
}

function RefundForm({ data, onClose }: { data: InvoiceIsland; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function send() {
    setBusy(true); setError('')
    try {
      const { ok, answer } = await post(`/api/shopkit/invoice/${encodeURIComponent(data.number)}/refund`, { secret: data.secret, reason })
      if (ok) return done('Permintaan refund terkirim.')
      if (answer.errors?.reason) setError(answer.errors.reason); else toast.error(answer.error ?? 'Gagal mengirim permintaan refund.')
    } finally { setBusy(false) }
  }
  return <Panel title="Minta Refund">
    <F id="reason" label="Alasan" error={error}><Textarea id="reason" rows={3} maxLength={REFUND_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} /></F>
    <div className="flex gap-2">
      <Button size="lg" disabled={busy} onClick={() => void send()}>{busy && <Loader2 className="animate-spin" />}Kirim Permintaan</Button>
      <Button size="lg" variant="ghost" onClick={onClose}>Batal</Button>
    </div>
  </Panel>
}

/** `/konfirmasi`: find the invoice from the order number and the email or phone used at checkout. */
export function LookupForm() {
  const [number, setNumber] = useState('')
  const [contact, setContact] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function find() {
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/shopkit/order-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number, contact }) })
      const answer = await response.json().catch(() => ({})) as { url?: string; error?: string }
      if (answer.url) { window.location.href = answer.url; return }
      setError(answer.error ?? 'Pesanan tidak ditemukan.')
    } catch { setError('Gagal mencari pesanan. Periksa koneksi.') } finally { setBusy(false) }
  }
  return <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(e) => { e.preventDefault(); void find() }}>
    <F id="number" label="Nomor pesanan"><Input id="number" required placeholder="mis. TB-261213000001" value={number} onChange={(e) => setNumber(e.target.value)} /></F>
    <F id="contact" label="Email atau telepon saat checkout"><Input id="contact" required value={contact} onChange={(e) => setContact(e.target.value)} /></F>
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Cari Pesanan</Button>
  </form>
}
