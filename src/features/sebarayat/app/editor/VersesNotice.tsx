/** @jsxImportSource react */
import { AlertTriangle, LoaderCircle, RotateCw } from 'lucide-react'
import { COPY, type UiLang } from './i18n'
import type { VersesStatus } from './useVerses'

/** Lies over the empty preview while the verses cannot be drawn. `compact` (the mini preview) shows only the icon. */
export function VersesNotice({ status, lang, onRetry, compact }: { status: VersesStatus; lang: UiLang; onRetry?: () => void; compact?: boolean }) {
  if (status === 'ready') return null
  const t = COPY[lang]
  const loading = status === 'loading'
  const text = loading ? t.versesLoading : status === 'data_failed' ? t.versesFailed : t.fontFailed
  const Icon = loading ? LoaderCircle : AlertTriangle
  return (
    <div
      role={compact ? undefined : loading ? 'status' : 'alert'}
      aria-hidden={compact}
      className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground"
    >
      <Icon className={`size-5 shrink-0 ${loading ? 'motion-safe:animate-spin' : 'text-destructive'}`} />
      {!compact && <p className="max-w-56">{text}</p>}
      {!compact && !loading && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-95"
        >
          <RotateCw className="size-4" />
          {t.retry}
        </button>
      )}
    </div>
  )
}

/** Empties the preview but keeps its shape, so the page does not jump when the verse appears. */
export function clearCanvas(canvas: HTMLCanvasElement, { w, h }: { w: number; h: number }): void {
  canvas.width = w
  canvas.height = h
}
