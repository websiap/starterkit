/** @jsxImportSource react */
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { t } from '@/locale'

/** Actionable message when copying to the clipboard fails (non-HTTPS page vs denied permission). */
export function clipboardErrorMessage(isSecureContext = typeof window === 'undefined' ? true : window.isSecureContext): string {
  return isSecureContext
    ? t('Gagal menyalin. Izinkan akses papan klip di browser, atau pilih teksnya lalu salin sendiri.')
    : t('Tidak bisa menyalin di halaman non-HTTPS. Pilih teksnya, lalu salin sendiri.')
}

type Props = {
  /** Text to copy, or a function returning it (called only on click). */
  text: string | (() => string | Promise<string>)
  label?: string
  copiedLabel?: string
  /** Optional toast text shown after copying. */
  successMessage?: string
  /** Overrides the default clipboard-refused guidance. */
  errorMessage?: string
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
  className?: string
  disabled?: boolean
  onCopied?: () => void
}

/** Copies text to the clipboard, shows transient "Tersalin" feedback, announces it, and guides users when refused. */
export function CopyButton({
  text,
  label = t('Salin'),
  copiedLabel = t('Tersalin'),
  successMessage,
  errorMessage,
  variant = 'outline',
  size = 'sm',
  className,
  disabled = false,
  onCopied,
}: Props) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const timer = useRef<number | null>(null)
  const iconOnly = size?.startsWith('icon') ?? false

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
  }, [])

  async function copy() {
    if (busy) return
    setBusy(true)
    setAnnouncement('')
    try {
      const value = typeof text === 'function' ? await text() : text
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('clipboard-unavailable')
      }
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setAnnouncement(successMessage ?? copiedLabel)
      if (successMessage) toast.success(successMessage)
      onCopied?.()
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        setCopied(false)
        setAnnouncement('')
        timer.current = null
      }, 1800)
    } catch {
      const message = errorMessage ?? clipboardErrorMessage()
      setAnnouncement(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  const accessibleName = copied ? copiedLabel : label
  return <>
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={disabled}
      loading={busy}
      aria-label={iconOnly ? accessibleName : undefined}
      title={iconOnly ? accessibleName : undefined}
      onClick={(event) => {
        event.stopPropagation()
        void copy()
      }}
    >
      {copied ? <Check className="text-success" /> : <Copy />}
      {!iconOnly && (copied ? copiedLabel : label)}
    </Button>
    <span role="status" aria-live="polite" className="sr-only">{announcement}</span>
  </>
}
