/** @jsxImportSource react */
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/ui/components/button'

/** A text to take elsewhere, with a button that copies it. */
export function CopyText({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      window.setTimeout(() => setState('idle'), 1800)
    } catch { setState('failed') }
  }
  return <div className="space-y-2">
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
      <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm select-all">{text}</code>
      <Button type="button" variant="outline" className="shrink-0 self-start" onClick={copy}>{state === 'copied' ? <Check /> : <Copy />}{state === 'copied' ? 'Tersalin' : label}</Button>
    </div>
    <p role="status" className="text-sm text-destructive empty:hidden">{state === 'failed' ? 'Gagal menyalin. Pilih teksnya lalu salin sendiri.' : ''}</p>
  </div>
}
