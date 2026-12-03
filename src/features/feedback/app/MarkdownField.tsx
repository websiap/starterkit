/** @jsxImportSource react */
import { lazy, Suspense, useDeferredValue } from 'react'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'

const MarkdownPreview = lazy(() => import('./MarkdownPreview'))

/** A Markdown textarea with a live preview beside it (below it on narrow screens). */
export function MarkdownField({ id, label, value, onChange, maxLength, rows = 14, error }: {
  id: string; label: string; value: string; onChange: (value: string) => void; maxLength: number; rows?: number; error?: string
}) {
  const preview = useDeferredValue(value)
  return <div className="grid gap-4 xl:grid-cols-2">
    <div className="space-y-2">
      <Label htmlFor={id}>{label} <span className="font-normal text-muted-foreground">(Markdown)</span></Label>
      <Textarea id={id} value={value} onChange={event => onChange(event.target.value)} maxLength={maxLength} rows={rows} className="font-mono text-sm" aria-invalid={Boolean(error)}
        aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">## Judul bagian, **tebal**, - daftar, [tautan](https://…). HTML dan gambar tidak ditampilkan.</p>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
    <div className="space-y-2">
      <p className="text-sm font-medium" id={`${id}-preview`}>Pratinjau</p>
      <div aria-labelledby={`${id}-preview`} role="region" className="min-h-40 rounded-md border bg-background p-4 text-sm">
        {preview.trim()
          ? <Suspense fallback={<p className="text-muted-foreground">Memuat pratinjau…</p>}><MarkdownPreview source={preview} /></Suspense>
          : <p className="text-muted-foreground">Mulai menulis untuk melihat pratinjau.</p>}
      </div>
    </div>
  </div>
}
