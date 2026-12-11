/** @jsxImportSource react */
import { useState } from 'react'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { isAddress } from '@/features/mail/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'

/** Sends a test message with the saved settings. Unsaved edits are not used, so the button waits for them to be saved. */
export default function MailTest({ dirty }: { dirty: boolean }) {
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const address = to.trim()

  async function send() {
    setBusy(true); setFailure(null)
    try {
      await request('/api/admin/mail/test', 'POST', { to: address })
      toast.success(`Email tes terkirim ke ${address}. Periksa kotak masuk (dan folder spam).`)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Gagal mengirim email tes.')
    } finally { setBusy(false) }
  }

  return <div className="grid gap-2">
    <Label htmlFor="mail-test-to">Kirim email tes</Label>
    <div className="flex flex-wrap items-center gap-2">
      <Input id="mail-test-to" type="email" className="max-w-sm" placeholder="alamat@contoh.id" value={to} onChange={(event) => setTo(event.target.value)} />
      <Button type="button" variant="outline" disabled={busy || dirty || !isAddress(address)} onClick={send}><Send />{busy ? 'Mengirim…' : 'Kirim'}</Button>
    </div>
    <p className="text-sm text-muted-foreground">{dirty ? 'Simpan perubahan dulu: email tes memakai pengaturan yang tersimpan.' : 'Memakai pengaturan yang tersimpan.'}</p>
    {failure && <Alert variant="destructive" role="alert"><AlertDescription className="break-words">{failure}</AlertDescription></Alert>}
  </div>
}
