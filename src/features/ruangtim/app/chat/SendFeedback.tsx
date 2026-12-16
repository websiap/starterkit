/** @jsxImportSource react */
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { dismissSend, retrySend, type PendingSend } from '../sends'

export function SendFeedback({ send, disabled = false }: { send: PendingSend; disabled?: boolean }) {
  const [refusal, setRefusal] = useState<string | null>(null)
  if (send.status !== 'failed') return <p role="status" className="text-xs text-muted-foreground">{send.status === 'pending' ? send.content.kind === 'upload' ? 'Mengunggah…' : 'Mengirim…' : 'Terkirim'}</p>
  return <div className="space-y-1">
    <p role="alert" className="text-xs text-destructive">Gagal mengirim. {refusal ?? send.error}</p>
    {send.content.kind === 'upload' && <p className="text-xs text-muted-foreground">Periksa percakapan sebelum memilih ulang berkas. Unggahan tidak dikirim ulang otomatis.</p>}
    <div className="flex gap-1">
      {send.retryable && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={disabled} onClick={() => {
        setRefusal(null)
        try { retrySend(send.clientId) } catch (error) { setRefusal(error instanceof Error ? error.message : 'Belum bisa mengirim ulang.') }
      }}>Kirim ulang</Button>}
      <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => dismissSend(send.clientId)}>Tutup</Button>
    </div>
  </div>
}
