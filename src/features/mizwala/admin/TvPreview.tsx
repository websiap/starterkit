/** @jsxImportSource react */
// A live preview of the TV beside a form: the unsaved settings, the running text, and a moment to show.
import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { PHASE_LABELS, type PhaseId } from '../lib/phases'
import { TvFrame, type PreviewContent } from './TvFrame'

const selectClass = 'h-9 rounded-md border border-input bg-background px-3 text-sm'
/** What the preview can show: a phase, or `dekat`, the last 15 minutes before a prayer. */
type Moment = PhaseId | 'dekat'
const MOMENTS: Moment[] = ['normal', 'dekat', 'menjelang', 'adzan', 'iqomah', 'sholat', 'khutbah', 'syuruq', 'tarawih']
const momentLabel = (moment: Moment) => moment === 'dekat' ? 'Mendekati adzan (15 menit)' : PHASE_LABELS[moment]

export default function TvPreview({ settings, ticker, slides, initialPhase = 'normal', description = 'Berubah seketika saat isian diubah, sebelum disimpan.' }: PreviewContent & { initialPhase?: PhaseId; description?: string }) {
  const [moment, setMoment] = useState<Moment>(initialPhase)
  const [portrait, setPortrait] = useState(false)
  return <Card className="lg:sticky lg:top-4">
    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
      <div className="space-y-1.5"><CardTitle>Pratinjau</CardTitle><CardDescription>{description}</CardDescription></div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2"><Label htmlFor="preview-shape" className="text-xs text-muted-foreground">Posisi TV</Label>
        <select id="preview-shape" className={selectClass} value={portrait ? 'pt' : 'ls'} onChange={event => setPortrait(event.target.value === 'pt')}><option value="ls">Mendatar</option><option value="pt">Tegak</option></select></span>
        <span className="flex items-center gap-2"><Label htmlFor="preview-phase" className="text-xs text-muted-foreground">Fase</Label>
        <select id="preview-phase" className={selectClass} value={moment} onChange={event => setMoment(event.target.value as Moment)}>
          {MOMENTS.map(id => <option key={id} value={id}>{momentLabel(id)}</option>)}
        </select></span></div>
    </CardHeader>
    <CardContent>
      <div className={portrait ? 'mx-auto aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-md border bg-black' : 'aspect-video w-full overflow-hidden rounded-md border bg-black'}>
        <TvFrame settings={settings} ticker={ticker} slides={slides} phase={moment === 'normal' || moment === 'dekat' ? null : moment} near={moment === 'dekat'} title="Pratinjau layar TV" />
      </div>
    </CardContent>
  </Card>
}
