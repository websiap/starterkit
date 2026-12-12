/** @jsxImportSource react */
// A live preview of the TV: the real /tv page in preview mode inside a frame, fed the unsaved settings, the running
// text, and a phase to show. Same page, same CSS, so what the admin sees is what the TV shows.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { PHASE_LABELS, type PhaseId } from '../lib/phases'
import type { TickerItem } from '../lib/ticker'
import type { ScreenSlide } from '../lib/slides'
import type { ScreenInfo } from '../lib/info'
import { useQuery } from '@tanstack/react-query'

const selectClass = 'h-9 rounded-md border border-input bg-background px-3 text-sm'
const PHASES: (PhaseId | 'normal')[] = ['normal', 'menjelang', 'adzan', 'iqomah', 'sholat', 'khutbah', 'syuruq', 'tarawih']

export default function TvPreview({ settings, ticker, slides, initialPhase = 'normal', description = 'Berubah seketika saat isian diubah, sebelum disimpan.' }: { settings: Record<string, unknown> | null; ticker: TickerItem[]; slides?: ScreenSlide[]; initialPhase?: PhaseId; description?: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const info = useQuery<ScreenInfo>({ queryKey: ['/api/admin/mizwala/info/screen'] }).data
  const [phase, setPhase] = useState<PhaseId>(initialPhase)
  const send = useCallback(() => {
    if (!settings) return
    frame.current?.contentWindow?.postMessage({ type: 'mizwala-preview', settings, ticker, slides, info, phase: phase === 'normal' ? null : phase }, location.origin)
  }, [settings, ticker, slides, info, phase])

  useEffect(() => { send() }, [send])
  useEffect(() => {
    const ready = (event: MessageEvent) => { if (event.origin === location.origin && event.source === frame.current?.contentWindow && (event.data as { type?: string })?.type === 'mizwala-preview-ready') send() }
    window.addEventListener('message', ready)
    return () => window.removeEventListener('message', ready)
  }, [send])

  const portrait = settings?.['mizwala.layout'] === 'portrait'
  return <Card className="lg:sticky lg:top-4">
    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
      <div className="space-y-1.5"><CardTitle>Pratinjau</CardTitle><CardDescription>{description}</CardDescription></div>
      <div className="flex items-center gap-2"><Label htmlFor="preview-phase" className="text-xs text-muted-foreground">Fase</Label>
        <select id="preview-phase" className={selectClass} value={phase} onChange={event => setPhase(event.target.value as PhaseId)}>
          {PHASES.map(id => <option key={id} value={id}>{PHASE_LABELS[id]}</option>)}
        </select></div>
    </CardHeader>
    <CardContent>
      <div className={portrait ? 'mx-auto aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-md border bg-black' : 'aspect-video w-full overflow-hidden rounded-md border bg-black'}>
        <iframe ref={frame} src="/tv?preview" title="Pratinjau layar TV" className="h-full w-full border-0" tabIndex={-1} />
      </div>
    </CardContent>
  </Card>
}
