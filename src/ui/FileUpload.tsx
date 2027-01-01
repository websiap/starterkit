/** @jsxImportSource react */
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { FileText, Loader2, RefreshCw, Upload, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { LOCALE, t } from '@/locale'

export type FileUploadProps = {
  id?: string
  /** Currently selected file (controlled). */
  file: File | null
  /** Called with the validated file, or `null` when removed. */
  onChange: (file: File | null) => void
  /** Comma-separated MIME types or extensions, e.g. `image/png,image/jpeg,.webp`. */
  accept?: string
  /** Maximum file size in bytes. */
  maxSize?: number
  /** Hint for phone camera or gallery via the native file input's `capture` attribute. */
  capture?: 'user' | 'environment' | boolean
  /** Upload progress (0–100) shown while the caller uploads. */
  progress?: number
  /** Shows a busy indicator and disables changing or removing the file. */
  busy?: boolean
  disabled?: boolean
  /** Sets `aria-required` on the input; callers validate on submit and pass `error` to show a message. */
  required?: boolean
  /** Existing image URL to show before a new file is selected. */
  currentPreviewUrl?: string | null
  /** Alt text for `currentPreviewUrl`. */
  currentPreviewAlt?: string
  /** External validation or upload error message. */
  error?: string
  /** Accessible label for the file input when not wrapped in `<Field>`. */
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  'aria-required'?: boolean | 'true' | 'false'
  /** Label for the browse button when empty. */
  chooseLabel?: string
  /** Helper text shown inside the drop area. */
  hint?: string
  /** Extra classes for the image preview container (e.g. a dark surface for a dark-mode logo). */
  previewClassName?: string
  className?: string
}

/** Formats a byte count in the current locale (B, KB, MB). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toLocaleString(LOCALE, { maximumFractionDigits: kb < 10 ? 1 : 0 })} KB`
  const mb = kb / 1024
  return `${mb.toLocaleString(LOCALE, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`
}

/** Checks whether `file` matches a comma-separated HTML `accept` string. */
export function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true
  const tokens = accept.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
  if (tokens.length === 0) return true
  const mime = file.type.toLowerCase()
  const name = file.name.toLowerCase()
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token)
    if (token.endsWith('/*')) return mime.startsWith(token.slice(0, -1))
    return mime === token
  })
}

const isImageFile = (file: File | null) =>
  Boolean(file && (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(file.name)))

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file || !isImageFile(file)) { setUrl(null); return }
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

/**
 * Controlled file and image picker with button, drop area, image preview (object URLs are revoked automatically),
 * client-side type/size validation, replace/remove controls, and optional busy/progress feedback.
 * It does not upload by itself, know any routes, or submit via native form `name`: the caller holds and sends the `File`.
 * When `required` is set, validate before submit and pass a visible message through `error` (or `<Field error={...}>`).
 */
export function FileUpload({
  id,
  file,
  onChange,
  accept,
  maxSize,
  capture,
  progress,
  busy = false,
  disabled = false,
  required = false,
  currentPreviewUrl = null,
  currentPreviewAlt,
  error,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  chooseLabel,
  hint,
  previewClassName,
  className,
}: FileUploadProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const errorId = `${inputId}-upload-error`
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const objectUrl = useObjectUrl(file)

  const blocked = disabled || busy
  const activeError = error || localError
  const previewSrc = objectUrl ?? (file ? null : currentPreviewUrl)
  const clampedProgress = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.max(0, Math.min(100, Math.round(progress)))
    : null
  const describedBy = [ariaDescribedBy, localError && !error ? errorId : undefined].filter(Boolean).join(' ') || undefined

  function resetInput() {
    if (inputRef.current) inputRef.current.value = ''
  }

  function selectFile(candidate: File | undefined) {
    if (!candidate) return
    if (!matchesAccept(candidate, accept)) {
      setLocalError(t('Format file tidak didukung.'))
      resetInput()
      return
    }
    if (typeof maxSize === 'number' && candidate.size > maxSize) {
      setLocalError(t('Ukuran file lebih besar dari {size}.', { size: formatFileSize(maxSize) }))
      resetInput()
      return
    }
    setLocalError(null)
    onChange(candidate)
    resetInput()
  }

  function handleRemove() {
    if (blocked) return
    setLocalError(null)
    resetInput()
    onChange(null)
    queueMicrotask(() => inputRef.current?.focus())
  }

  function openPicker() {
    if (blocked) return
    inputRef.current?.click()
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!blocked && !dragging) setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDragging(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (blocked) return
    selectFile(event.dataTransfer.files?.[0])
  }

  return (
    <div data-slot="file-upload" aria-busy={busy || undefined} className={cn('space-y-2', className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        capture={capture}
        disabled={blocked}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={activeError ? true : ariaInvalid}
        aria-required={ariaRequired ?? (required || undefined)}
        className="peer sr-only"
        onChange={(event) => selectFile(event.target.files?.[0])}
      />

      <div
        data-slot="file-upload-dropzone"
        data-dragging={dragging || undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'rounded-lg border border-dashed border-input bg-background/50 p-4 transition-colors outline-none dark:bg-input/10',
          'peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50',
          dragging && 'border-primary bg-primary/5',
          activeError && 'border-destructive',
          blocked && 'opacity-60',
        )}
      >
        {previewSrc && (
          <div className={cn('mb-3 flex items-center justify-center rounded-md border bg-muted/40 p-3', previewClassName)}>
            <img
              src={previewSrc}
              alt={file ? t('Pratinjau {name}', { name: file.name }) : (currentPreviewAlt ?? t('Pratinjau gambar'))}
              className="max-h-24 w-auto max-w-full object-contain"
            />
          </div>
        )}

        {file ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {!previewSrc && <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={blocked} onClick={openPicker}>
                <RefreshCw aria-hidden="true" />
                {t('Ganti')}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={blocked} onClick={handleRemove} aria-label={t('Hapus {name}', { name: file.name })}>
                <X aria-hidden="true" />
                {t('Hapus')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 text-center sm:flex-row sm:justify-between sm:text-left">
            <div className="flex flex-col items-center gap-1 sm:flex-row sm:gap-3">
              <Upload className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium">{t('Seret file ke sini atau pilih dari perangkat')}</p>
                {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" tabIndex={-1} disabled={blocked} onClick={openPicker}>
              {chooseLabel ?? t('Pilih file')}
            </Button>
          </div>
        )}

        {(busy || clampedProgress !== null) && (
          <div className="mt-3 space-y-1.5" role="status">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                {busy && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {busy ? t('Memproses…') : t('Mengunggah…')}
              </span>
              {clampedProgress !== null && <span>{clampedProgress}%</span>}
            </div>
            {clampedProgress !== null && (
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={clampedProgress}
                className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full bg-primary transition-[width]" style={{ width: `${clampedProgress}%` }} />
              </div>
            )}
          </div>
        )}
      </div>

      {localError && !error && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {localError}
        </p>
      )}
    </div>
  )
}
