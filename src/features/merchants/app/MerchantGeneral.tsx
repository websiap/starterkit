/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { KeyRound, Send, Trash2, Webhook } from 'lucide-react'
import { MERCHANT_LIMITS, type ApiCredentials, type CallbackSecret, type Merchant } from '@/features/merchants/contract'
import type { PingResult } from '@/features/callbacks/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request, useUnsaved } from '@/ui/shared'
import { MerchantFrame } from './MerchantFrame'
import { SecretDialog, type Secret } from './SecretDialog'
import { CodeTabs, HowTo } from '@/features/guide/app/CodeTabs'
import { PAID_CALLBACK_EXAMPLE, checkCredentials, createAndPoll, verifyCallback } from '@/features/guide/snippets'
import { errorText } from './format'

/** `/admin/merchants/:id`: profile, API key, callback, and deletion. */
export default function MerchantGeneralRoute() {
  return <MerchantFrame>{(merchant) => <MerchantGeneral key={merchant.id} merchant={merchant} />}</MerchantFrame>
}

const inputOf = (merchant: Merchant) => ({ name: merchant.name, active: merchant.active, callback_url: merchant.callback_url ?? '' })

type Shown = { title: string; secrets: Secret[]; credentials?: ApiCredentials }

function MerchantGeneral({ merchant }: { merchant: Merchant }) {
  const [shown, setShown] = useState<Shown | null>(null)
  return <div className="grid gap-6">
    <Profile merchant={merchant} />
    <ApiKey merchant={merchant} onSecrets={setShown} />
    <Callback merchant={merchant} onSecrets={setShown} />
    <Danger merchant={merchant} />
    {shown && <SecretDialog title={shown.title} secrets={shown.secrets} onClose={() => setShown(null)}>
      {shown.credentials && <div className="grid min-w-0 gap-2 border-t pt-4">
        <p className="text-sm font-medium">Coba sekarang</p>
        <p className="text-sm text-muted-foreground">Contoh ini sudah berisi key dan secret Anda. Jalankan untuk memastikan tanda tangannya benar; permintaannya tidak membuat tagihan. Setelah itu, pindahkan secret ke variabel lingkungan server.</p>
        <CodeTabs code={(language) => checkCredentials(language, { origin: location.origin, apiKey: shown.credentials!.api_key, apiSecret: shown.credentials!.api_secret })} />
      </div>}
    </SecretDialog>}
  </div>
}

function Profile({ merchant }: { merchant: Merchant }) {
  const [form, setForm] = useState(inputOf(merchant))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(form) !== JSON.stringify(inputOf(merchant))
  useUnsaved(dirty, busy)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const saved = await request<Merchant>(`/api/admin/merchants/${merchant.id}`, 'PUT', { ...form, qris_payload: merchant.qris_payload })
      setForm(inputOf(saved)); toast.success('Merchant tersimpan.')
    } catch (error) { setError(errorText(error, 'Gagal menyimpan merchant.')) }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>Profil</CardTitle><CardDescription>Nama tampil di dashboard. Merchant nonaktif menolak API key-nya; callback tagihan lama tetap dikirim.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="grid gap-5">
      <div className="grid gap-2"><Label htmlFor="name">Nama</Label><Input id="name" required maxLength={MERCHANT_LIMITS.name} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
      <div className="grid gap-2">
        <Label htmlFor="callback_url">Callback URL</Label>
        <Input id="callback_url" type="url" inputMode="url" placeholder="https://toko-anda.com/webhook/kriskris" maxLength={MERCHANT_LIMITS.callbackUrl} value={form.callback_url} onChange={(event) => setForm({ ...form, callback_url: event.target.value })} aria-describedby="callback-help" />
        <p id="callback-help" className="text-xs text-muted-foreground">Kami POST ke alamat ini saat tagihan lunas atau kedaluwarsa. Server Anda harus membalas 2xx dalam 10 detik.</p>
      </div>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.active} onCheckedChange={(checked) => setForm({ ...form, active: checked === true })} />Aktif: terima request API dari merchant ini</label>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={!dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>{dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}</div>
    </fieldset></form></CardContent>
  </Card>
}

/** A button that asks before replacing an existing secret. */
function Rotate({ exists, label, warning, onConfirm, busy }: { exists: boolean; label: string; warning: string; onConfirm: () => void; busy: boolean }) {
  const [asking, setAsking] = useState(false)
  return <>
    <Button variant={exists ? 'outline' : 'default'} disabled={busy} onClick={() => exists ? setAsking(true) : onConfirm()}><KeyRound />{busy ? 'Membuat…' : exists ? `Ganti ${label}` : `Buat ${label}`}</Button>
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Ganti {label}?</AlertDialogTitle><AlertDialogDescription>{warning}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={onConfirm}>Ganti</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
}

function ApiKey({ merchant, onSecrets }: { merchant: Merchant; onSecrets: (shown: Shown) => void }) {
  const [busy, setBusy] = useState(false)
  async function generate() {
    setBusy(true)
    try {
      const credentials = await request<ApiCredentials>(`/api/admin/merchants/${merchant.id}/api-key`, 'POST')
      onSecrets({ title: 'API key baru', secrets: [{ label: 'API key', value: credentials.api_key }, { label: 'API secret', value: credentials.api_secret }], credentials })
    } catch (error) { toast.error(errorText(error, 'Gagal membuat API key.')) }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>API key</CardTitle><CardDescription>Server Anda menandatangani tiap request dengan API secret (HMAC-SHA256). Keduanya hanya tampil sekali.</CardDescription></CardHeader>
    <CardContent className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm">{merchant.api_key_prefix ? <>Aktif: <span className="font-mono">{merchant.api_key_prefix}…</span></> : <span className="text-muted-foreground">Belum ada API key.</span>}</p>
      <Rotate exists={!!merchant.api_key_prefix} label="API key" busy={busy} onConfirm={generate} warning="Key dan secret lama langsung berhenti bekerja. Perbarui server Anda segera setelah ini." />
    </CardContent>
    <CardContent>
      <HowTo title="Cara memakai API">
        <p className="text-muted-foreground">Setiap request membawa <code>X-API-Key</code>, <code>X-Kriskris-Timestamp</code> (selisih maks. 5 menit), dan <code>X-Kriskris-Signature</code>: <code>v1=</code> + HMAC-SHA256 dengan API secret atas 5 baris (timestamp, METHOD, path, query, sha256 body). Fungsi <code>bridge</code> di bawah sudah mengerjakannya. Simpan key dan secret di variabel lingkungan <code>BRIDGE_API_KEY</code> dan <code>BRIDGE_API_SECRET</code>.</p>
        <CodeTabs title="Buat & pantau tagihan" code={(language) => createAndPoll(language, { origin: location.origin })} />
        <p className="text-xs text-muted-foreground">Batas 60 request per menit per key. Daftar error dan aturan nominal: <a className="underline" href="/panduan#status" target="_blank" rel="noreferrer">panduan lengkap</a>.</p>
      </HowTo>
    </CardContent>
  </Card>
}

function Callback({ merchant, onSecrets }: { merchant: Merchant; onSecrets: (shown: Shown) => void }) {
  const [busy, setBusy] = useState(false)
  const [pinging, setPinging] = useState(false)
  const [ping, setPing] = useState<PingResult | null>(null)
  async function generate() {
    setBusy(true)
    try {
      const result = await request<CallbackSecret>(`/api/admin/merchants/${merchant.id}/callback-secret`, 'POST')
      onSecrets({ title: 'Callback secret baru', secrets: [{ label: 'Callback secret', value: result.callback_secret }] })
    } catch (error) { toast.error(errorText(error, 'Gagal membuat secret.')) }
    finally { setBusy(false) }
  }
  async function sendPing() {
    setPinging(true); setPing(null)
    try { setPing(await request<PingResult>(`/api/admin/merchants/${merchant.id}/test-ping`, 'POST')) }
    catch (error) { toast.error(errorText(error, 'Gagal mengirim test.ping.')) }
    finally { setPinging(false) }
  }
  const ready = !!merchant.callback_url && merchant.has_callback_secret
  return <Card>
    <CardHeader><CardTitle>Callback</CardTitle><CardDescription>Tiap callback ditandatangani: header <code>X-Kriskris-Signature: sha256=…</code> adalah HMAC-SHA256 body mentah dengan callback secret.</CardDescription></CardHeader>
    <CardContent className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm">{merchant.has_callback_secret ? 'Callback secret sudah dibuat.' : <span className="text-muted-foreground">Belum ada callback secret.</span>}</p>
        <Rotate exists={merchant.has_callback_secret} label="callback secret" busy={busy} onConfirm={generate} warning="Callback berikutnya ditandatangani dengan secret baru. Server Anda akan menolaknya sampai secret-nya diperbarui." />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button variant="outline" disabled={!ready || pinging} onClick={sendPing}><Send />{pinging ? 'Mengirim…' : 'Kirim test.ping'}</Button>
        {!ready && <span className="text-sm text-muted-foreground">Isi callback URL dan buat secret dulu.</span>}
      </div>
      {ping && <Alert variant={ping.delivered ? 'default' : 'destructive'} role="status"><Webhook /><AlertDescription>
        {ping.delivered ? `Diterima: server Anda membalas HTTP ${ping.status}.` : ping.status ? `Ditolak: server Anda membalas HTTP ${ping.status}. Kami coba lagi otomatis.` : 'Tidak ada balasan (alamat tidak terjangkau, timeout 10 detik, atau redirect). Kami coba lagi otomatis.'}
      </AlertDescription></Alert>}
      <HowTo title="Contoh callback & verifikasi">
        <p className="text-muted-foreground">Bridge mengirim POST JSON saat tagihan API lunas (<code>invoice.paid</code>) atau kedaluwarsa (<code>invoice.expired</code>). Tagihan manual tidak mengirim callback. Verifikasi tanda tangan atas body mentah, cocokkan <code>amount</code> dengan total pesanan, lalu balas 2xx dalam 10 detik. Gagal dibalas: dicoba ulang 5 kali (1 menit sampai 12 jam) dengan <code>delivery_id</code> yang sama, jadi abaikan <code>delivery_id</code> yang sudah diproses.</p>
        <pre className="max-h-64 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-100"><code>{`POST ${merchant.callback_url ?? '/webhook/kriskris'}\nX-Kriskris-Event: invoice.paid\nX-Kriskris-Delivery: ${PAID_CALLBACK_EXAMPLE.delivery_id}\nX-Kriskris-Signature: sha256=<hex>\n\n${JSON.stringify({ ...PAID_CALLBACK_EXAMPLE, merchant_id: merchant.id }, null, 2)}`}</code></pre>
        <CodeTabs title="Verifikasi tanda tangan" languages={['node', 'php']} code={(language) => verifyCallback(language as 'node' | 'php')} />
      </HowTo>
    </CardContent>
  </Card>
}

function Danger({ merchant }: { merchant: Merchant }) {
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const navigate = useNavigate()
  async function remove() {
    try { await request(`/api/admin/merchants/${merchant.id}`, 'DELETE'); toast.success('Merchant dihapus.'); await navigate('/admin/merchants') }
    catch (error) { toast.error(errorText(error, 'Gagal menghapus merchant.')) }
  }
  return <Card className="border-destructive/40">
    <CardHeader><CardTitle>Hapus merchant</CardTitle><CardDescription>Semua tagihan dan riwayat callback merchant ini ikut terhapus. API key-nya langsung berhenti bekerja.</CardDescription></CardHeader>
    <CardContent><Button variant="destructive" onClick={() => { setTyped(''); setAsking(true) }}><Trash2 />Hapus merchant</Button></CardContent>
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Hapus {merchant.name} secara permanen?</AlertDialogTitle><AlertDialogDescription>Ketik nama merchant untuk melanjutkan. Tindakan ini tidak bisa dibatalkan.</AlertDialogDescription></AlertDialogHeader>
        <Input aria-label="Nama merchant" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={merchant.name} />
        <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={typed !== merchant.name} onClick={() => void remove()}>Hapus</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Card>
}
