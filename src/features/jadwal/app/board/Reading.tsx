/** @jsxImportSource react */
// A published or archived timetable: the views of the board to look at, with the data of the day it was published.
import { useMemo, useRef } from 'react'
import { Copy, Printer } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Tabs, TabsContent } from '@/ui/components/tabs'
import { statusOf } from '../../check'
import type { Draft, DraftInfo, State } from '../../contract'
import { compile, open } from '../../rules'
import { when } from '../bits'
import { useLinks } from '../links'
import { Frozen } from '../school'
import { useCopy } from '../timetables/copy'
import { About } from './Board'
import { Calendar } from './Calendar'
import { Everything } from './Everything'
import { useArrows } from './hands'
import { fullText, labelsOf } from './labels'
import { Recap } from './Recap'
import { useView, ViewBar, type View } from './View'

export function Reading({ info, draft: { placements }, snapshot }: { info: DraftInfo; draft: Draft; snapshot: State }) {
  const at = useView(snapshot, info.id), { view, kind, who, show } = at, copy = useCopy(), links = useLinks(), area = useRef<HTMLDivElement>(null), arrows = useArrows<HTMLDivElement>()
  const model = useMemo(() => compile(snapshot), [snapshot]), labels = useMemo(() => labelsOf(snapshot, model), [snapshot, model]), timetable = useMemo(() => open(model, placements), [model, placements])
  const status = useMemo(() => statusOf(snapshot, timetable), [snapshot, timetable]), views = useMemo(() => ({ timetable, labels, bad: new Map<number, string>(), picked: null, places: [] }), [timetable, labels])
  return <div ref={area} className="space-y-3"><h1 className="sr-only">Papan</h1>
    <Tabs value={view} onValueChange={next => show(next as View)} className="gap-3">
      <ViewBar at={at} info={info}><Button asChild variant="outline"><Link to={links.print(info.id, at.word, who)}><Printer />Cetak</Link></Button><Button variant="outline" onClick={() => void copy(info)}><Copy />Jadikan draf</Button></ViewBar>
      <p className="rounded-xl border bg-card px-3 py-2 text-sm"><span className="font-medium">{info.status === 'published' ? 'Jadwal ini sudah terbit.' : 'Jadwal ini sudah diganti dan masuk arsip.'}</span> <span className="text-muted-foreground">Terbit {when(info.publishedAt!)}. {status.text}. Untuk mengubahnya, jadikan draf dulu.</span></p>
      {view !== 'recap' && <About area={area} text={b => (labels[b] ? fullText(timetable, labels[b], b) : '')} />}
      <Frozen snapshot={snapshot}><TabsContent value={view} tabIndex={-1}><div {...arrows}>
        {view === 'all' ? <Everything {...views} onClass={id => show('class', id)} /> : kind ? <Calendar {...views} kind={kind} id={who!} /> : <Recap timetable={timetable} onTeacher={id => show('teacher', id)} />}
      </div></TabsContent></Frozen>
    </Tabs></div>
}
