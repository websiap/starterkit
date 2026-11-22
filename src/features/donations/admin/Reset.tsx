/** @jsxImportSource react */
// The CS/administrator password reset (DESIGN §2) on the administrator's member page: open requests CS recorded (each
// with how the identity was confirmed through the number on file), the temporary password the administrator sets —
// shown once, to hand over through the confirmed channel — and cancelling. Fundraiser balances or open payouts will
// hold a reset for administrator review when the fundraiser ledger lands (phase 6).
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import type { ResetRequest } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { showNumber } from '@/features/donations/contract'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const KEY = ['/api/operasional/reset']

/** A memorable temporary password an administrator can read out over the confirmed channel (12–128 characters). */
export const suggestTemporary = () => {
  const pick = <T,>(items: T[]) => items[crypto.getRandomValues(new Uint32Array(1))[0]! % items.length]!
  const syllables = ['ba', 'ci', 'du', 'ke', 'ma', 'no', 'ri', 'sa', 'ta', 'wu']
  return `${pick(syllables)}${pick(syllables)}${pick(syllables)}${pick(syllables)}-${String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 9000))}`
}

function CompleteDialog({ request: open, onClose }: { request: ResetRequest; onClose: () => void }) {
  const client = useQueryClient()
  const [password, setPassword] = useState(suggestTemporary())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [temporary, setTemporary] = useState<string | null>(null)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const { temporary: set } = await request<{ temporary: string }>(`/api/operasional/reset/${open.id}`, 'POST', { password })
      setTemporary(set)
      void client.invalidateQueries({ queryKey: KEY })
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !temporary) onClose() }}>
    <DialogContent>
      {temporary !== null ? <>
        <DialogHeader><DialogTitle>Kata sandi sementara dibuat</DialogTitle>
          <DialogDescription>Untuk {open.name}. Berikan lewat jalur yang sama dengan konfirmasi identitasnya — bukan lewat pesan otomatis.</DialogDescription></DialogHeader>
        <div className="rounded-lg border bg-muted/40 p-4 text-center">
          <p className="font-mono text-lg font-semibold">{temporary}</p>
          <p className="text-xs text-muted-foreground">Tampilkan sekali di sini. Member wajib menggantinya saat masuk berikutnya.</p>
        </div>
        <DialogFooter><Button onClick={() => { void navigator.clipboard?.writeText(temporary).catch(() => {}); onClose() }}>Salin dan tutup</Button></DialogFooter>
      </> : <>
        <DialogHeader><DialogTitle>Tetap kata sandi sementara</DialogTitle>
          <DialogDescription>Untuk {open.name} ({open.whatsapp ? showNumber(open.whatsapp) : 'tanpa nomor'}). Semua sesinya ditutup, dan kata sandi wajib diganti saat masuk berikutnya.</DialogDescription></DialogHeader>
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="space-y-2"><Label htmlFor="temporary-password">Kata sandi sementara</Label>
              <Input id="temporary-password" value={password} onChange={event => setPassword(event.target.value)} required maxLength={128} autoComplete="off" /></div>
            {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
              <Button type="submit">{busy ? 'Menyimpan…' : 'Tetapkan'}</Button></DialogFooter>
          </fieldset>
        </form>
      </>}
    </DialogContent>
  </Dialog>
}

/** The open requests, with the administrator's completion and every actor's cancellation. */
export function ResetRequests() {
  const client = useQueryClient()
  const { data } = useQuery<{ resets: ResetRequest[] }>({ queryKey: KEY })
  const [completing, setCompleting] = useState<ResetRequest | null>(null)
  const refresh = () => void client.invalidateQueries({ queryKey: KEY })
  const resets = data?.resets ?? []
  async function cancel(one: ResetRequest) {
    try { await request(`/api/operasional/reset/${one.id}`, 'DELETE'); toast.success('Permintaan reset dibatalkan.'); refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.') }
  }
  return <>
    {resets.length > 0 && <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4" />Permintaan reset kata sandi</CardTitle>
        <CardDescription>CS mengajukan setelah mengonfirmasi identitas lewat nomor di berkas. Admin menetapkan kata sandi sementaranya.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {resets.map(one => <div key={one.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm">
          <div className="min-w-0 space-y-0.5">
            <p className="font-medium">{one.name}{one.whatsapp && <span className="text-muted-foreground tabular-nums"> · {showNumber(one.whatsapp)}</span>}</p>
            <p className="text-xs text-muted-foreground">Diajukan {when.format(one.requestedAt)} oleh {one.requestedBy || '—'}: “{one.note}”</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setCompleting(one)}>Tetap kata sandi sementara…</Button>
            <Button size="sm" variant="outline" onClick={() => void cancel(one)}>Batalkan</Button>
          </div>
        </div>)}
      </CardContent>
    </Card>}
    {/* Outside the card: completing the last request empties the list, and the password must stay on screen. */}
    {completing && <CompleteDialog request={completing} onClose={() => setCompleting(null)} />}
  </>
}

/** The dialog CS (or an administrator) uses to record a member's reset request and how the identity was confirmed. */
export function RequestResetDialog({ member, onClose }: { member: { userId: number; name: string }; onClose: () => void }) {
  const client = useQueryClient()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await request('/api/operasional/reset', 'POST', { userId: member.userId, note })
      toast.success(`Permintaan reset untuk ${member.name} dicatat. Admin menetapkan kata sandi sementaranya.`)
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>Ajukan reset kata sandi — {member.name}</DialogTitle>
        <DialogDescription>Catat cara identitasnya dikonfirmasi: hubungi atau kirim pesan ke nomor di berkas, jangan cukup nomornya disebut saja.</DialogDescription></DialogHeader>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-4">
          <div className="space-y-2"><Label htmlFor="reset-note">Cara konfirmasi identitas</Label>
            <Textarea id="reset-note" value={note} onChange={event => setNote(event.target.value)} required maxLength={500} rows={3}
              placeholder="Misal: ditelepon di 0812-… pukul 10.20, yang menjawab mengenali data dirinya." autoFocus /></div>
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
            <Button type="submit">{busy ? 'Menyimpan…' : 'Ajukan'}</Button></DialogFooter>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>
}
