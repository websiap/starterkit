/** @jsxImportSource react */
import { useState } from 'react'
import { Mail, Send } from 'lucide-react'
import { toast } from 'sonner'
import type { EmailState, SendEmailWidgetV1 } from '@/features/alurkerja/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'

const STATUS = {
  pending: { label: 'Dalam antrean', variant: 'secondary' },
  sent: { label: 'Terkirim', variant: 'default' },
  failed: { label: 'Gagal', variant: 'destructive' },
} as const

/** The email of a task: what is sent, the state of the last send, and the button to send it. `fill` puts in the values. */
export function EmailWidget({ widget, state, enabled, taskDone, fill, send }: {
  widget: SendEmailWidgetV1
  state: EmailState | undefined
  enabled: boolean
  taskDone: boolean
  fill: (template: string) => string
  send: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const automatic = widget.trigger === 'on_complete'

  async function run() {
    setBusy(true)
    try {
      await send()
      toast.success('Email masuk antrean kirim.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim email.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-background p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 font-medium">
          <Mail className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 break-words">{widget.label || 'Kirim email'}</span>
        </div>
        {state ? <Badge variant={STATUS[state.status].variant}>{STATUS[state.status].label}</Badge>
          : automatic && taskDone ? <Badge variant="destructive">Tidak terkirim</Badge> : null}
      </div>
      <dl className="grid gap-1 text-xs">
        <div className="flex gap-2"><dt className="w-14 shrink-0 text-muted-foreground">Kepada</dt><dd className="min-w-0 break-words">{fill(widget.to)}</dd></div>
        <div className="flex gap-2"><dt className="w-14 shrink-0 text-muted-foreground">Subjek</dt><dd className="min-w-0 break-words font-medium">{fill(widget.subject)}</dd></div>
      </dl>
      <p className="max-h-60 overflow-y-auto whitespace-pre-line break-words border-t pt-3 leading-relaxed">{fill(widget.body)}</p>
      {state?.error && state.status !== 'sent' && <p className="text-xs text-destructive">{state.error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {!enabled ? 'Pengiriman email belum diaktifkan admin di Pengaturan.'
            : automatic ? 'Dikirim otomatis saat tugas ini diselesaikan.' : 'Simpan isian dulu: email memakai nilai yang tersimpan.'}
        </p>
        {(!automatic || taskDone) && (
          <Button type="button" size="sm" variant="outline" disabled={busy || !enabled} onClick={() => void run()}>
            <Send className="size-3.5" />
            {state || automatic ? 'Kirim ulang' : 'Kirim email'}
          </Button>
        )}
      </div>
    </div>
  )
}
