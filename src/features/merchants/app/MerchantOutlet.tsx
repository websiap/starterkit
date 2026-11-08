/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LogIn, RefreshCw, Unplug } from 'lucide-react'
import type { Merchant } from '@/features/merchants/contract'
import type { GobizConnection } from '@/features/gobiz/contract'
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

/** `/app/merchants/:id/outlet`: the GoBiz connection and the outlet's static QRIS payload. */
export default function MerchantOutletRoute() {
  return <MerchantFrame>{(merchant) => <div className="grid gap-6"><GoBiz merchant={merchant} /><Qris key={merchant.qris_payload ?? ''} merchant={merchant} /></div>}</MerchantFrame>
}

function GoBiz({ merchant }: { merchant: Merchant }) {
  const { data, error } = useQuery<{ connection: GobizConnection | null }>({ queryKey: [`/api/merchants/${merchant.id}/gobiz`] })
  const [relogin, setRelogin] = useState(false)
  const connection = data?.connection ?? null
  return <Card>
    <CardHeader><CardTitle>GoBiz</CardTitle><CardDescription>Bridge membaca mutasi outlet ini untuk mencocokkan pembayaran. Satu merchant memakai satu outlet. Uang tetap masuk langsung ke outlet Anda.</CardDescription></CardHeader>
    <CardContent className="grid gap-5 text-sm">
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
      {!data && !error && <p role="status" className="text-muted-foreground">Memuat koneksi GoBiz…</p>}
      {data && connection && <Session merchant={merchant} connection={connection} onRelogin={() => setRelogin(true)} />}
      {data && (!connection || relogin || connection.status === 'expired') && <Login merchant={merchant} email={connection?.email} onDone={() => setRelogin(false)} />}
      {data && connection?.status === 'active' && <OutletPicker key={merchant.outlet_id ?? ''} merchant={merchant} connection={connection} />}
    </CardContent>
  </Card>
}

function Session({ merchant, connection, onRelogin }: { merchant: Merchant; connection: GobizConnection; onRelogin: () => void }) {
  const [asking, setAsking] = useState(false)
  async function disconnect() {
    try { await request(`/api/merchants/${merchant.id}/gobiz`, 'DELETE'); toast.success('GoBiz diputus.') }
    catch (error) { toast.error(errorText(error, 'Gagal memutus GoBiz.')) }
  }
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="flex flex-wrap items-center gap-2">
        {connection.status === 'active' ? <Badge>Sesi aktif</Badge> : <Badge variant="destructive">Sesi berakhir</Badge>}
        <span>{connection.email}</span>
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

function Login({ merchant, email: knownEmail, onDone }: { merchant: Merchant; email?: string; onDone: () => void }) {
  const [email, setEmail] = useState(knownEmail ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await request(`/api/merchants/${merchant.id}/gobiz/login`, 'POST', { email, password }); setPassword(''); toast.success('GoBiz tersambung.'); onDone() }
    catch (error) { setError(errorText(error, 'Login GoBiz gagal.')) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="grid gap-4 rounded-lg border bg-muted/30 p-4"><fieldset disabled={busy} className="grid gap-4">
    <p className="font-medium">Login akun GoBiz outlet</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2"><Label htmlFor="gobiz-email">Email</Label><Input id="gobiz-email" type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} /></div>
      <div className="grid gap-2"><Label htmlFor="gobiz-password">Password</Label><Input id="gobiz-password" type="password" autoComplete="off" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>
    </div>
    <p className="text-xs text-muted-foreground">Password hanya dipakai sekali untuk login ke portal GoBiz dan tidak disimpan. Yang disimpan hanya token sesi, terenkripsi. Login dengan OTP belum tersedia.</p>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    <div><Button type="submit"><LogIn />{busy ? 'Menghubungkan…' : 'Login GoBiz'}</Button></div>
  </fieldset></form>
}

function OutletPicker({ merchant, connection }: { merchant: Merchant; connection: GobizConnection }) {
  const [outlet, setOutlet] = useState(merchant.outlet_id ?? '')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await request(`/api/merchants/${merchant.id}/gobiz`, 'PUT', { outlet_id: outlet }); toast.success('Outlet dipilih.') }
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
  const trimmed = payload.trim()
  const checked = trimmed ? inspectStaticQris(trimmed) : null
  const dirty = trimmed !== (merchant.qris_payload ?? '')
  useUnsaved(dirty, busy)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      await request<Merchant>(`/api/merchants/${merchant.id}`, 'PUT', { name: merchant.name, active: merchant.active, callback_url: merchant.callback_url, qris_payload: trimmed || null })
      toast.success('Payload QRIS tersimpan.')
    } catch (error) { setError(errorText(error, 'Gagal menyimpan payload QRIS.')) }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>Payload QRIS statis</CardTitle><CardDescription>Isi teks dari QRIS statis outlet (stiker atau unduhan GoBiz). Tiap tagihan memakai payload ini dengan nominal pasti dan CRC dihitung ulang. Tagihan yang sudah dibuat tidak berubah.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="qris">Payload</Label>
        <Textarea id="qris" className="min-h-28 font-mono text-xs break-all" spellCheck={false} maxLength={512} placeholder="000201010211…6304ABCD" value={payload} onChange={(event) => setPayload(event.target.value)} aria-describedby="qris-check" />
        <p id="qris-check" className="text-xs" role="status">
          {!checked ? <span className="text-muted-foreground">Pindai stiker QRIS dengan aplikasi pembaca QR, lalu tempel teksnya di sini.</span>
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
