/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ImageUp, LogIn, RefreshCw, Smartphone, Unplug } from 'lucide-react'
import type { Merchant } from '@/features/merchants/contract'
import { normalizePhone, type GobizConnection, type OtpSent } from '@/features/gobiz/contract'
import { cn } from '@/ui/utils'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Input } from '@/ui/components/input'
import { inspectStaticQris } from '@/features/qris/emv'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, useUnsaved } from '@/ui/shared'
import { MerchantFrame } from './MerchantFrame'
import { dateTime, errorText } from './format'
import { readQrFromImage } from './qr-image'

/** `/admin/merchants/:id/outlet`: the GoBiz connection and the outlet's static QRIS payload. */
export default function MerchantOutletRoute() {
  return <MerchantFrame>{(merchant) => <div className="grid gap-6"><GoBiz merchant={merchant} /><Qris key={merchant.qris_payload ?? ''} merchant={merchant} /></div>}</MerchantFrame>
}

function GoBiz({ merchant }: { merchant: Merchant }) {
  const { data, error } = useQuery<{ connection: GobizConnection | null }>({ queryKey: [`/api/admin/merchants/${merchant.id}/gobiz`] })
  const [relogin, setRelogin] = useState(false)
  const connection = data?.connection ?? null
  return <Card>
    <CardHeader><CardTitle>GoBiz</CardTitle><CardDescription>Bridge membaca mutasi outlet ini untuk mencocokkan pembayaran. Satu merchant memakai satu outlet. Uang tetap masuk langsung ke outlet Anda.</CardDescription></CardHeader>
    <CardContent className="grid gap-5 text-sm">
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
      {!data && !error && <p role="status" className="text-muted-foreground">Memuat koneksi GoBiz…</p>}
      {data && connection && <Session merchant={merchant} connection={connection} onRelogin={() => setRelogin(true)} />}
      {data && (!connection || relogin || connection.status === 'expired') && <Login merchant={merchant} account={connection?.account} onDone={() => setRelogin(false)} />}
      {data && connection?.status === 'active' && <OutletPicker key={merchant.outlet_id ?? ''} merchant={merchant} connection={connection} />}
    </CardContent>
  </Card>
}

function Session({ merchant, connection, onRelogin }: { merchant: Merchant; connection: GobizConnection; onRelogin: () => void }) {
  const [asking, setAsking] = useState(false)
  async function disconnect() {
    try { await request(`/api/admin/merchants/${merchant.id}/gobiz`, 'DELETE'); toast.success('GoBiz diputus.') }
    catch (error) { toast.error(errorText(error, 'Gagal memutus GoBiz.')) }
  }
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="flex flex-wrap items-center gap-2">
        {connection.status === 'active' ? <Badge>Sesi aktif</Badge> : <Badge variant="destructive">Sesi berakhir</Badge>}
        <span>{connection.account}</span>
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRelogin}><RefreshCw />Login ulang</Button>
        <Button variant="ghost" size="sm" onClick={() => setAsking(true)}><Unplug />Putuskan</Button>
      </div>
    </div>
    <p className="text-muted-foreground">
      Tersambung {dateTime.format(connection.connected_at)}
      {connection.last_polled_at ? ` · mutasi terakhir dibaca ${dateTime.format(connection.last_polled_at)}` : ' · mutasi dibaca saat ada tagihan menunggu'}
    </p>
    {connection.last_error && <Alert variant={connection.status === 'expired' ? 'destructive' : 'default'} role="status"><AlertDescription>{connection.last_error}</AlertDescription></Alert>}
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Putuskan GoBiz?</AlertDialogTitle><AlertDialogDescription>Sesi dan pilihan outlet dihapus. Tagihan yang masih menunggu tidak akan tercatat lunas dan akan kedaluwarsa. API menjawab gobiz_offline sampai Anda login lagi.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => void disconnect()}>Putuskan</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}

function Login({ merchant, account, onDone }: { merchant: Merchant; account?: string; onDone: () => void }) {
  const [method, setMethod] = useState<'otp' | 'password'>(account?.includes('@') ? 'password' : 'otp')
  const tab = (value: typeof method, label: string) =>
    <button type="button" role="tab" aria-selected={method === value} onClick={() => setMethod(value)}
      className={cn('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', method === value ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
  return <div className="grid gap-4 rounded-lg border bg-muted/30 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="font-medium">Login akun GoBiz outlet</p>
      <div role="tablist" aria-label="Cara login" className="inline-flex rounded-lg bg-muted p-1">{tab('otp', 'OTP lewat SMS')}{tab('password', 'Email & password')}</div>
    </div>
    {method === 'otp' ? <OtpLogin merchant={merchant} onDone={onDone} /> : <PasswordLogin merchant={merchant} email={account?.includes('@') ? account : ''} onDone={onDone} />}
  </div>
}

/** Seconds left until `at`, ticking every second while positive. */
function useCountdown(at: number | null) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!at || at <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [at])
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0
}

function OtpLogin({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState<OtpSent | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const resendIn = useCountdown(sent?.resend_at ?? null)
  const expiresIn = useCountdown(sent?.expires_at ?? null)
  const normalized = normalizePhone(phone)

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (busy || !normalized) return
    setBusy(true); setError('')
    try { setSent(await request<OtpSent>(`/api/admin/merchants/${merchant.id}/gobiz/otp`, 'POST', { phone })); setCode('') }
    catch (error) { setError(errorText(error, 'Gagal mengirim OTP.')) }
    finally { setBusy(false) }
  }
  async function verify(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await request(`/api/admin/merchants/${merchant.id}/gobiz/otp/verify`, 'POST', { otp: code }); toast.success('GoBiz tersambung.'); onDone() }
    catch (error) { setError(errorText(error, 'Kode OTP ditolak.')) }
    finally { setBusy(false) }
  }

  if (!sent) return <form onSubmit={send}><fieldset disabled={busy} className="grid gap-4">
    <div className="grid gap-2 sm:max-w-sm">
      <Label htmlFor="gobiz-phone">Nomor HP akun GoBiz</Label>
      <Input id="gobiz-phone" type="tel" inputMode="tel" autoComplete="off" required placeholder="0812 3456 7890" value={phone} onChange={(event) => setPhone(event.target.value)} />
    </div>
    <p className="text-xs text-muted-foreground">GoBiz mengirim kode lewat SMS ke nomor ini. Kode tidak disimpan; yang disimpan hanya token sesi, terenkripsi.</p>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div><Button type="submit" disabled={!normalized}><Smartphone />{busy ? 'Mengirim…' : 'Kirim OTP'}</Button></div>
  </fieldset></form>

  return <form onSubmit={verify}><fieldset disabled={busy} className="grid gap-4">
    <p className="text-sm">Kode {sent.length} digit dikirim lewat SMS ke <span className="font-medium">{sent.phone}</span>. {expiresIn > 0 ? `Berlaku ${Math.ceil(expiresIn / 60)} menit lagi.` : 'Kode sudah kedaluwarsa; minta kode baru.'}</p>
    <div className="grid gap-2 sm:max-w-48">
      <Label htmlFor="gobiz-otp">Kode OTP</Label>
      <Input id="gobiz-otp" autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" required className="font-mono tracking-[0.5em]" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, sent.length))} />
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" disabled={code.length !== sent.length || expiresIn === 0}><LogIn />{busy ? 'Memeriksa…' : 'Verifikasi'}</Button>
      <Button type="button" variant="outline" disabled={resendIn > 0} onClick={() => void send()}>{resendIn > 0 ? `Kirim ulang (${resendIn} dtk)` : 'Kirim ulang'}</Button>
      <Button type="button" variant="ghost" onClick={() => { setSent(null); setError('') }}>Ganti nomor</Button>
    </div>
  </fieldset></form>
}

function PasswordLogin({ merchant, email: knownEmail, onDone }: { merchant: Merchant; email: string; onDone: () => void }) {
  const [email, setEmail] = useState(knownEmail)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await request(`/api/admin/merchants/${merchant.id}/gobiz/login`, 'POST', { email, password }); setPassword(''); toast.success('GoBiz tersambung.'); onDone() }
    catch (error) { setError(errorText(error, 'Login GoBiz gagal.')) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2"><Label htmlFor="gobiz-email">Email</Label><Input id="gobiz-email" type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} /></div>
      <div className="grid gap-2"><Label htmlFor="gobiz-password">Password</Label><Input id="gobiz-password" type="password" autoComplete="off" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>
    </div>
    <p className="text-xs text-muted-foreground">Email dan password harus sudah diatur di portal GoBiz. Password hanya dipakai sekali untuk login dan tidak disimpan.</p>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div><Button type="submit"><LogIn />{busy ? 'Menghubungkan…' : 'Login GoBiz'}</Button></div>
  </fieldset></form>
}

function OutletPicker({ merchant, connection }: { merchant: Merchant; connection: GobizConnection }) {
  const [outlet, setOutlet] = useState(merchant.outlet_id ?? '')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await request(`/api/admin/merchants/${merchant.id}/gobiz`, 'PUT', { outlet_id: outlet }); toast.success('Outlet dipilih.') }
    catch (error) { toast.error(errorText(error, 'Gagal memilih outlet.')) }
    finally { setBusy(false) }
  }
  return <div className="grid gap-2 border-t pt-4">
    <Label htmlFor="outlet">Outlet</Label>
    <div className="flex flex-wrap gap-2">
      <select id="outlet" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm sm:max-w-sm" value={outlet} onChange={(event) => setOutlet(event.target.value)}>
        <option value="" disabled>Pilih outlet…</option>
        {connection.outlets.map((item) => <option key={item.id} value={item.id}>{item.name === item.id ? item.id : `${item.name} (${item.id})`}</option>)}
      </select>
      <Button variant={merchant.outlet_id ? 'outline' : 'default'} disabled={busy || !outlet || outlet === merchant.outlet_id} onClick={() => void save()}>{busy ? 'Menyimpan…' : 'Pakai outlet ini'}</Button>
    </div>
    <p className="text-xs text-muted-foreground">{merchant.outlet_id ? `Tagihan dibayar ke ${merchant.outlet_name} (${merchant.outlet_id}). Pastikan payload QRIS di bawah milik outlet yang sama.` : 'Selama outlet belum dipilih, API menjawab 422 gobiz_offline.'}</p>
  </div>
}

function Qris({ merchant }: { merchant: Merchant }) {
  const [payload, setPayload] = useState(merchant.qris_payload ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const trimmed = payload.trim()
  const checked = trimmed ? inspectStaticQris(trimmed) : null

  /** Reads the QR in the image on this device and puts its text in the field; the usual check then validates it. */
  async function readImage(file: File | undefined) {
    if (!file || reading) return
    setReading(true); setError('')
    try {
      const text = (await readQrFromImage(file)).trim()
      setPayload(text)
      const result = inspectStaticQris(text)
      if ('error' in result) setError(`QR terbaca, tapi bukan QRIS statis yang valid: ${result.error}`)
      else toast.success(`QRIS terbaca: ${result.merchantName}. Periksa lalu simpan.`)
    } catch (error) { setError(errorText(error, 'Gagal membaca gambar.')) }
    finally { setReading(false); if (fileInput.current) fileInput.current.value = '' }
  }
  const dirty = trimmed !== (merchant.qris_payload ?? '')
  useUnsaved(dirty, busy)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      await request<Merchant>(`/api/admin/merchants/${merchant.id}`, 'PUT', { name: merchant.name, active: merchant.active, callback_url: merchant.callback_url, qris_payload: trimmed || null })
      toast.success('Payload QRIS tersimpan.')
    } catch (error) { setError(errorText(error, 'Gagal menyimpan payload QRIS.')) }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>Payload QRIS statis</CardTitle><CardDescription>QRIS statis outlet: unggah gambarnya atau tempel teks payload-nya. Tiap tagihan memakai payload ini dengan nominal pasti dan CRC dihitung ulang. Tagihan yang sudah dibuat tidak berubah.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="grid gap-4">
      <div className="grid gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <Label htmlFor="qris">Payload</Label>
          <input ref={fileInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => void readImage(event.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" disabled={reading} onClick={() => fileInput.current?.click()}><ImageUp />{reading ? 'Membaca gambar…' : 'Unggah gambar QRIS'}</Button>
        </div>
        <Textarea id="qris" className={cn('min-h-28 font-mono text-xs break-all', dragging && 'border-primary ring-2 ring-primary/30')} spellCheck={false} maxLength={512}
          placeholder="Tempel teks payload (000201010211…6304ABCD), atau seret / tempel gambar QRIS ke sini." value={payload} onChange={(event) => setPayload(event.target.value)} aria-describedby="qris-check"
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true) } }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { const file = event.dataTransfer.files[0]; if (file) { event.preventDefault(); setDragging(false); void readImage(file) } }}
          onPaste={(event) => { const file = [...event.clipboardData.files].find((item) => item.type.startsWith('image/')); if (file) { event.preventDefault(); void readImage(file) } }} />
        <p id="qris-check" className="text-xs" role="status">
          {!checked ? <span className="text-muted-foreground">Unggah gambar QRIS statis outlet (stiker, poster, atau unduhan GoBiz). Gambar dibaca di perangkat ini dan tidak diunggah ke server.</span>
            : 'error' in checked ? <span className="text-destructive">{checked.error}</span>
            : <span className="text-primary">Valid: {checked.merchantName}{checked.city ? `, ${checked.city}` : ''}.</span>}
        </p>
      </div>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!dirty || (checked !== null && 'error' in checked)}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
      </div>
    </fieldset></form></CardContent>
  </Card>
}
