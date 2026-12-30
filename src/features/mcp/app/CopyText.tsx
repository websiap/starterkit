/** @jsxImportSource react */
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { t } from '@/locale'
import { Button } from '@/ui/components/button'

/** An address, command or configuration as text, with a button that copies it. `label` names the button. */
export function CopyText({ text, label }: { text: string; label: string }) {
  async function copy() {
    try { await navigator.clipboard.writeText(text); toast.success(t('Disalin.')) }
    catch { toast.error(t('Tidak bisa menyalin. Pilih teksnya, lalu salin sendiri.')) }
  }
  return <div className="flex items-start gap-2">
    <code className="block max-h-48 min-w-0 flex-1 overflow-auto rounded-md border bg-muted px-3 py-2 text-sm wrap-anywhere whitespace-pre-wrap">{text}</code>
    <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label={label} title={label} onClick={copy}><Copy /></Button>
  </div>
}
