/** @jsxImportSource react */
// Two timetables side by side: their numbers, and the lessons that differ.
import { useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { differences } from '../../compare'
import type { DraftInfo } from '../../contract'
import { byId } from '../../data'
import type { Model } from '../../rules'
import { CARD, SELECT, Title } from '../bits'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { useTimetable, type Loaded } from './load'

const SHOWN = 40
const KIND = { draft: 'draf', published: 'terbit', archived: 'arsip' }

export function Compare({ pair, model }: { pair: [DraftInfo, DraftInfo]; model: Model }) {
  const { state } = useSchool(), links = useLinks(), navigate = useNavigate(), a = useTimetable(pair[0], model), b = useTimetable(pair[1], model), error = a.error ?? b.error
  const choose = (side: 0 | 1, id: number) => navigate(links.timetables(side ? [pair[0].id, id] : [id, pair[1].id]), { replace: true })
  const select = (side: 0 | 1) => <select aria-label={side ? 'Jadwal kedua' : 'Jadwal pertama'} className={`${SELECT} w-full font-medium`} value={pair[side].id} onChange={event => choose(side, Number(event.target.value))}>{state.drafts.map(({ id, name, status }) => <option key={id} value={id} disabled={id === pair[1 - side]!.id}>{name} ({KIND[status]})</option>)}</select>
  return <div className="space-y-6"><Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={links.timetables()}><ArrowLeft />Semua jadwal</Link></Button>
    <Title text="Bandingkan dua jadwal" hint="Angka keduanya, lalu pelajaran yang berbeda." />
    <div className="grid grid-cols-2 gap-2 sm:gap-4">{select(0)}{select(1)}</div>
    {a.loaded && b.loaded ? <Both a={a.loaded} b={b.loaded} /> : error ? <p className="text-destructive">{error.message}</p> : <Skeleton className="h-64 w-full" />}</div>
}

function Both({ a, b }: { a: Loaded; b: Loaded }) {
  const { state } = useSchool(), all = useMemo(() => differences(a, b), [a, b]), [own, setOwn] = useState(0), [more, setMore] = useState(false)
  const numbers: [string, number, number][] = [
    ['Pertemuan belum mendapat tempat', a.status.total - a.status.placed, b.status.total - b.status.placed], ['Pelajaran belum punya guru', a.status.noTeacher, b.status.noTeacher], ['Bentrok', a.status.clashes, b.status.clashes],
    ['Jam kosong kelas', a.status.classGaps, b.status.classGaps], ['Jam kosong guru', a.status.teacherGaps, b.status.teacherGaps], ...(state.sites.length ? [['Hari guru pindah lokasi', a.status.siteDays, b.status.siteDays] as [string, number, number]] : []),
  ]
  const classes = [...a.state.classes, ...b.state.classes.filter(({ id }) => !byId(a.state.classes, id))].filter(({ id }) => all.some(item => item.classes.includes(id))), chosen = byId(classes, own) ? own : 0, rows = all.filter(item => !chosen || item.classes.includes(chosen))
  // Fewer is better in every row.
  const cell = (mine: number, other: number) => <dd className={cn('text-lg tabular-nums', mine < other ? 'font-semibold text-success' : mine > other ? '' : 'text-muted-foreground')}>{mine}{mine < other && <span className="sr-only"> (lebih baik)</span>}</dd>
  return <><dl className={`${CARD} divide-y px-4`}>{numbers.map(([label, one, two]) => <div key={label} className="grid grid-cols-2 gap-x-2 py-2.5 sm:gap-x-4"><dt className="col-span-2 text-sm text-muted-foreground">{label}</dt>{cell(one, two)}{cell(two, one)}</div>)}</dl>
    <section className="space-y-3" aria-label="Pelajaran yang berbeda"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{all.length ? `${rows.length} pelajaran berbeda` : 'Semua pelajaran sama'}</h3>
      {classes.length > 1 && <select aria-label="Kelas" className={SELECT} value={chosen} onChange={event => { setOwn(Number(event.target.value)); setMore(false) }}><option value={0}>Semua kelas</option>{classes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</div>
      {rows.length > 0 && <ul className={`${CARD} divide-y px-4 text-sm`}>{rows.slice(0, more ? undefined : SHOWN).map(({ lesson, name, a, b }) => <li key={lesson} className="grid grid-cols-2 gap-x-2 gap-y-0.5 py-2.5 sm:gap-x-4"><p className="col-span-2 font-medium">{name}</p><p className="min-w-0 text-muted-foreground">{a}</p><p className="min-w-0">{b}</p></li>)}
        {!more && rows.length > SHOWN && <li className="py-2"><Button variant="ghost" size="sm" onClick={() => setMore(true)}>Tampilkan {rows.length - SHOWN} lainnya</Button></li>}</ul>}</section></>
}
