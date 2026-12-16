/** @jsxImportSource react */
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { toTsv } from '@/ui/paste/parse'
import { t } from '@/locale'

type Cell = string | number | null | undefined

/**
 * "Salin" for a list or report: copies the rows as tab-separated text, which pastes as cells into Excel or Google
 * Sheets. `rows` may be a function, so a long table is only built when the button is pressed (it may be async, to
 * fetch every page first).
 */
export function CopyTsv({ rows, label = t('Salin'), size = 'sm', variant = 'outline' }: {
  rows: Cell[][] | (() => Cell[][] | Promise<Cell[][]>)
  label?: string
  size?: 'sm' | 'default'
  variant?: 'outline' | 'ghost'
}) {
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function copy() {
    setBusy(true)
    try {
      const data = typeof rows === 'function' ? await rows() : rows
      await navigator.clipboard.writeText(toTsv(data))
      toast.success(t('{count} baris disalin. Tempel di Excel atau Google Sheets.', { count: Math.max(0, data.length - 1) }))
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    } catch {
      toast.error(t('Gagal menyalin. Izinkan akses papan klip di browser, lalu coba lagi.'))
    } finally { setBusy(false) }
  }

  return <Button type="button" size={size} variant={variant} disabled={busy} onClick={copy}>
    {done ? <Check /> : <Copy />}{label}
  </Button>
}
