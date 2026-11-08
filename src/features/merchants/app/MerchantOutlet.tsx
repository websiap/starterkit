/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Link2 } from 'lucide-react'
import type { Merchant } from '@/features/merchants/contract'
import { inspectStaticQris } from '@/features/qris/emv'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, useUnsaved } from '@/ui/shared'
import { MerchantFrame } from './MerchantFrame'
import { errorText } from './format'

/** `/app/merchants/:id/outlet`: the GoBiz connection and the outlet's static QRIS payload. */
export default function MerchantOutletRoute() {
  return <MerchantFrame>{(merchant) => <div className="grid gap-6"><GoBiz merchant={merchant} /><Qris key={merchant.qris_payload ?? ''} merchant={merchant} /></div>}</MerchantFrame>
}

function GoBiz({ merchant }: { merchant: Merchant }) {
  return <Card>
    <CardHeader><CardTitle>GoBiz</CardTitle><CardDescription>Bridge membaca mutasi outlet ini untuk mencocokkan pembayaran. Satu merchant memakai satu outlet.</CardDescription></CardHeader>
    <CardContent className="grid gap-3 text-sm">
      {merchant.outlet_id
        ? <p className="flex flex-wrap items-center gap-2"><Badge>Terhubung</Badge>{merchant.outlet_name} <span className="font-mono text-xs text-muted-foreground">{merchant.outlet_id}</span></p>
        : <p className="flex flex-wrap items-center gap-2"><Badge variant="outline">Belum terhubung</Badge>Selama belum terhubung, API menjawab <code>422 gobiz_offline</code>.</p>}
      <Alert><Link2 /><AlertDescription>Login GoBiz dari dashboard sedang dibangun. Bagian ini akan berisi login akun outlet dan pilihan outlet.</AlertDescription></Alert>
    </CardContent>
  </Card>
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
