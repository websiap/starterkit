/** @jsxImportSource react */
// The member's WhatsApp number card (DESIGN §2): its verification status, the reverse verification (a code the member
// sends from their own WhatsApp to the organization's number), and changing the number (the login), which asks for the
// password and proves the new number the same way. The code is shown once, here — the server keeps only its hash.
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, KeyRound } from 'lucide-react'
import type { CodePurpose, MyCode } from '@/features/donations/contract'
import { CODE_PURPOSE_LABEL, showNumber } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { request } from '@/ui/shared'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const CODE_KEY = ['/api/akun/nomor']
/** 123456 → 1234-56, the way the CS screens group it. */
const showCode = (code: string) => code.length === 6 ? `${code.slice(0, 4)}-${code.slice(4)}` : code

type Issued = MyCode & { code: string; link: string }

/** What the member does with a fresh code: send it from their own WhatsApp, then wait for CS to match the message. */
function IssuedCode({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{CODE_PURPOSE_LABEL[issued.purpose]}</DialogTitle>
        <DialogDescription>Kirim kode ini dari WhatsApp nomor Anda ({showNumber(issued.number)}) ke nomor organisasi. CS akan mencocokkan pesan yang masuk.</DialogDescription></DialogHeader>
      <div className="space-y-3">
        <div className="rounded-lg border bg-muted/40 p-4 text-center">
          <p className="text-xs text-muted-foreground">Kode verifikasi</p>
          <p className="font-mono text-2xl font-semibold tracking-widest tabular-nums">{showCode(issued.code)}</p>
          <p className="text-xs text-muted-foreground">Berlaku sampai {when.format(issued.expiresAt)}. Satu kali pakai.</p>
        </div>
        <a className="inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline" href={issued.link} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="size-4" />Buka WhatsApp dan kirim kode
        </a>
        <p className="text-xs text-muted-foreground">Tautan hanya menyiapkan pesannya — pengiriman tetap dari aplikasi WhatsApp Anda, dan tidak dicatat sebagai terkirim.</p>
      </div>
      <DialogFooter><Button onClick={onClose}>Selesai</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Asks for a code: plain verification, or a number change with the current password (a sensitive change). */
function RequestDialog({ purpose, onClose }: { purpose: CodePurpose; onClose: () => void }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [issued, setIssued] = useState<Issued | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const body = purpose === 'change'
        ? { purpose, number: data.get('number'), password: data.get('password') }
        : { purpose }
      const result = await request<Issued>('/api/akun/nomor', 'POST', body)
      client.invalidateQueries({ queryKey: CODE_KEY })
      client.invalidateQueries({ queryKey: ['/api/akun/profil'] })
      setIssued(result)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal membuat kode.'); setBusy(false) }
  }
  if (issued) return <IssuedCode issued={issued} onClose={() => { setIssued(null); onClose() }} />
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{CODE_PURPOSE_LABEL[purpose]}</DialogTitle>
        <DialogDescription>{purpose === 'change'
          ? 'Nomor baru menjadi nama masuk Anda setelah CS mencocokkan kodenya.'
          : 'CS akan mencocokkan kode yang Anda kirim dari nomor ini.'}</DialogDescription></DialogHeader>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-4">
          {purpose === 'change' && <>
            <div className="space-y-2"><Label htmlFor="new-number">Nomor WhatsApp baru</Label>
              <Input id="new-number" name="number" required maxLength={40} inputMode="tel" placeholder="0812 3456 7890" autoFocus /></div>
            <div className="space-y-2"><Label htmlFor="current-password">Kata sandi Anda saat ini</Label>
              <PasswordInput id="current-password" name="password" required maxLength={128} autoComplete="current-password" /></div>
          </>}
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
            <Button type="submit">{busy ? 'Membuat kode…' : 'Buat kode'}</Button></DialogFooter>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>
}

/** The open codes waiting for their message, with a way back from a stale one. */
function PendingCodes() {
  const client = useQueryClient()
  const { data } = useQuery<{ codes: MyCode[] }>({ queryKey: CODE_KEY })
  const codes = data?.codes ?? []
  if (!codes.length) return null
  async function cancelAll() {
    await request('/api/akun/nomor', 'DELETE')
    void client.invalidateQueries({ queryKey: CODE_KEY })
  }
  return <div className="space-y-2">
    {codes.map(code => <div key={code.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
      <div><p className="font-medium">{CODE_PURPOSE_LABEL[code.purpose]}</p>
        <p className="text-xs text-muted-foreground tabular-nums">Nomor {showNumber(code.number)} · menunggu pesan sampai {when.format(code.expiresAt)}</p></div>
      <Badge variant="outline">Menunggu</Badge>
    </div>)}
    <Button size="sm" variant="ghost" onClick={() => void cancelAll()}>Batalkan kode yang menunggu</Button>
  </div>
}

export function NumberCard({ whatsapp, verified }: { whatsapp: string; verified: boolean }) {
  const [request, setRequest] = useState<CodePurpose | null>(null)
  return <Card>
    <CardHeader><CardTitle>Nomor WhatsApp</CardTitle>
      <CardDescription>Dipakai untuk masuk dan dihubungi CS. Diverifikasi dengan kode yang Anda kirim sendiri dari WhatsApp ini.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <span className="font-medium tabular-nums">{showNumber(whatsapp)}</span>
        {verified ? <Badge>Terverifikasi</Badge> : <Badge variant="outline">Belum terverifikasi</Badge>}
      </div>
      <PendingCodes />
      <div className="flex flex-wrap gap-2">
        {!verified && <Button onClick={() => setRequest('verify')}><KeyRound />Verifikasi nomor ini</Button>}
        <Button variant="outline" onClick={() => setRequest('change')}>Ganti nomor…</Button>
      </div>
      {request && <RequestDialog purpose={request} onClose={() => setRequest(null)} />}
    </CardContent>
  </Card>
}
