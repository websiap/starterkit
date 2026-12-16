/** @jsxImportSource react */
import { useState } from 'react'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { isAddress, type TestMailResult } from '@/features/mail/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { RequestError, request } from '@/ui/shared'
import { t } from '@/locale'
import { rich } from '@/ui/rich'

/** Sends a test message with the saved settings. Unsaved edits are not used, so the button waits for them to be saved. */
export default function MailTest({ dirty }: { dirty: boolean }) {
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [reply, setReply] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<string[]>([])
  const address = to.trim()

  async function send() {
    setBusy(true); setFailure(null); setReply(null); setTranscript([])
    try {
      const result = await request<Extract<TestMailResult, { success: true }>>('/api/admin/mail/test', 'POST', { to: address })
      setReply(result.reply); setTranscript(result.transcript)
      toast.success(t('Server SMTP menerima email tes untuk {address}.', { address }))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : t('Gagal mengirim email tes.'))
      if (error instanceof RequestError) setTranscript((error.data as { transcript?: string[] }).transcript ?? [])
    } finally { setBusy(false) }
  }

  return <div className="grid gap-2">
    <Label htmlFor="mail-test-to">{t('Kirim email tes')}</Label>
    <div className="flex flex-wrap items-center gap-2">
      <Input id="mail-test-to" type="email" className="max-w-sm" placeholder="alamat@contoh.id" value={to} onChange={(event) => setTo(event.target.value)} />
      <Button type="button" variant="outline" disabled={busy || dirty || !isAddress(address)} onClick={send}><Send />{busy ? t('Mengirim…') : t('Kirim')}</Button>
    </div>
    <p className="text-sm text-muted-foreground">{dirty ? t('Simpan perubahan dulu: email tes memakai pengaturan yang tersimpan.') : t('Memakai pengaturan yang tersimpan.')}</p>
    {reply && <Alert role="status"><AlertDescription className="break-words">{rich('Diterima server: {reply}. Jika email tidak sampai, cari ID ini di log server SMTP, lalu periksa folder spam.', { reply: <code>{reply}</code> })}</AlertDescription></Alert>}
    {failure && <Alert variant="destructive" role="alert"><AlertDescription className="break-words">{failure}</AlertDescription></Alert>}
    {transcript.length > 0 && <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">{t('Percakapan dengan server SMTP')}</summary>
      <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-all">{transcript.join('\n')}</pre></details>}
  </div>
}
