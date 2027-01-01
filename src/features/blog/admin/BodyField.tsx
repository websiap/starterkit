/** @jsxImportSource react */
import { lazy, Suspense, useRef, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { LIMITS } from '@/features/blog/contract'
import type { MediaItem } from '@/features/blog/media/contract'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { MediaPicker } from './MediaLibrary'

const MarkdownPreview = lazy(() => import('./MarkdownPreview'))

/** The Markdown body of a post or page: write/preview tabs and a button that inserts an image from the library. */
export function BodyField({ value, onChange, error, busy, label = 'Isi (Markdown)' }: {
  value: string; onChange: (value: string) => void; error?: string; busy: boolean; label?: string
}) {
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [picking, setPicking] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)

  /** Inserts `![alt](/media/<id>)` at the cursor, on its own line. */
  function insert(item: MediaItem) {
    const area = ref.current
    const at = area ? area.selectionStart : value.length
    const before = value.slice(0, at)
    const snippet = `${before && !before.endsWith('\n') ? '\n\n' : ''}![${item.alt.replace(/[[\]]/g, '')}](${item.url})\n`
    onChange(before + snippet + value.slice(at))
    setTab('write')
    requestAnimationFrame(() => { ref.current?.focus(); ref.current?.setSelectionRange(at + snippet.length, at + snippet.length) })
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
      <label htmlFor="body" className="text-sm font-medium">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPicking(true)}><ImagePlus />Gambar</Button>
        <Tabs value={tab} onValueChange={(next) => setTab(next as 'write' | 'preview')}>
          <TabsList><TabsTrigger value="write">Tulis</TabsTrigger><TabsTrigger value="preview">Pratinjau</TabsTrigger></TabsList>
        </Tabs>
      </div>
    </div>
    {tab === 'write'
      ? <Textarea ref={ref} id="body" className="min-h-[480px] resize-y font-mono text-sm leading-relaxed" maxLength={LIMITS.body} value={value} disabled={busy}
          placeholder={'Tulis dengan Markdown: ## Subjudul, **tebal**, [tautan](https://…), ![gambar](/media/1)'}
          onChange={(event) => onChange(event.target.value)} aria-invalid={!!error} />
      : <div className="min-h-[480px] rounded-md border p-4"><Suspense fallback={<p className="text-sm text-muted-foreground">Memuat pratinjau…</p>}><MarkdownPreview source={value} /></Suspense></div>}
    {error ? <p className="text-xs text-destructive" role="alert">{error}</p>
      : <p className="text-xs text-muted-foreground">{value.length.toLocaleString('id-ID')} / {LIMITS.body.toLocaleString('id-ID')} karakter. HTML tidak dirender.</p>}
    <MediaPicker open={picking} onOpenChange={setPicking} onPick={insert} selected={null} title="Sisipkan gambar" />
  </div>
}
