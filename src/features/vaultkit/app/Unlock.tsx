/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { PasswordInput } from '@/ui/PasswordInput'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { confirmMasterPassword, unlock, useVault } from './session'

type Active = Extract<VaultStatus, { exists: true }>

/** The master password field and its button: runs `onPassword`, shows its error, and forgets what was typed. */
function MasterForm({ id, submit, busyLabel, onPassword }: { id: string; submit: string; busyLabel: string; onPassword: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (error && !busy) field.current?.focus() }, [error, busy]) // disabled, so unfocusable, while busy

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    if (!password) { setError('Isi master password.'); return }
    setBusy(true)
    setError('')
    try { await onPassword(password) } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Gagal. Coba lagi.')
      setPassword('')
      setBusy(false)
    }
  }

  return <form className="space-y-4" onSubmit={onSubmit} noValidate>
    <div className="space-y-2">
      <Label htmlFor={id}>Master password</Label>
      <PasswordInput ref={field} id={id} value={password} onChange={event => setPassword(event.target.value)} autoComplete="off" autoFocus disabled={busy}
        aria-invalid={error !== ''} aria-describedby={error ? `${id}-error` : undefined} />
    </div>
    {error && <Alert variant="destructive" role="alert" id={`${id}-error`}><AlertDescription>{error}</AlertDescription></Alert>}
    <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? busyLabel : submit}</Button>
  </form>
}

export function Unlock({ status }: { status: Active }) {
  const { reason } = useVault()
  return <Card className="max-w-md">
    <CardHeader>
      <CardTitle className="flex items-center gap-2"><LockKeyhole className="size-5" aria-hidden /> Brankas terkunci</CardTitle>
      <CardDescription>
        {reason === 'idle' ? 'Terkunci otomatis karena tidak dipakai. ' : ''}Isi master password untuk membuka isinya. Master password tidak dikirim ke server.
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {reason === 'session'
        ? <Alert role="alert"><AlertDescription><span>Sesi akun Anda berakhir. <a className="font-medium underline" href="/login?next=%2Fapp">Masuk lagi</a> untuk membuka brankas.</span></AlertDescription></Alert>
        : <MasterForm id="unlock" submit="Buka brankas" busyLabel="Membuka…" onPassword={password => unlock(password, status)} />}
      <p className="text-xs text-muted-foreground">Lupa master password? Tidak ada yang bisa memulihkannya. Periksa lembar darurat Anda.</p>
    </CardContent>
  </Card>
}

/** Bitwarden's "master password re-prompt" of an item. */
export function Reprompt({ status, open, onClose, onPassed }: { status: Active; open: boolean; onClose: () => void; onPassed: () => void }) {
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Item ini dijaga</DialogTitle>
        <DialogDescription>Isi master password sekali lagi untuk melihat isinya.</DialogDescription>
      </DialogHeader>
      <MasterForm id="reprompt" submit="Lihat item" busyLabel="Memeriksa…" onPassword={async password => { await confirmMasterPassword(password, status); onPassed() }} />
    </DialogContent>
  </Dialog>
}
