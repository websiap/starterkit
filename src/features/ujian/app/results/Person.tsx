/** @jsxImportSource react */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import type { AttemptReview, Exam, Violation } from '../../contract'
import { ReviewList, number } from '../question/Review'
import { FileUrl } from '../question/RichText'
import { useClock } from '../words'
import { spent } from './Results'

const LEFT: Record<Violation, string> = { hidden: 'membuka tab atau aplikasi lain', blur: 'keluar dari jendela ujian', fullscreen: 'keluar dari layar penuh' }
/** One participant's result with every answer beside the key. */
export function Person({ exam, id, place, onOpen, onClose }: { exam: Exam; id: number; place: number | null; onOpen: (id: number) => void; onClose: () => void }) {
  const base = `/api/ujian/exams/${exam.id}`, { data, error } = useQuery<AttemptReview>({ queryKey: [`${base}/results/${id}`] }), url = useMemo(() => (file: string) => `${base}/files/${file}`, [base]), { day, time } = useClock(), row = data?.row
  const fact = (label: string, value: string) => <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>
  return <FileUrl value={url}><Sheet open onOpenChange={open => { if (!open) onClose() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-2xl"><SheetHeader className="border-b pr-14"><SheetTitle className="break-words">{row?.name ?? 'Memuat…'}</SheetTitle><SheetDescription>{row ? [row.number, row.group, data.session].filter(Boolean).join(' · ') : error?.message}</SheetDescription></SheetHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">{!data || !row ? !error && <Skeleton className="h-64" /> : <>
      <dl className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 text-sm sm:grid-cols-4">{fact('Nilai', row.score === null ? 'Menunggu koreksi' : number(row.score))}{fact('Peringkat', place === null ? '–' : String(place))}{fact('Lama mengerjakan', spent(row.seconds))}{fact('Dikumpulkan', row.submitted_at ? `${day(row.submitted_at)} ${time(row.submitted_at)}` : 'Belum')}</dl>
      {data.others.length > 1 && <div className="flex flex-wrap items-center gap-2 text-sm"><span>Percobaan:</span>{data.others.map(other => <Button key={other.id} size="sm" variant={other.id === id ? 'default' : 'outline'} aria-pressed={other.id === id} onClick={() => onOpen(other.id)}>{other.try} ({other.score === null ? 'menunggu' : number(other.score)})</Button>)}</div>}
      {data.leaves.length > 0 && <details className="rounded-xl border bg-card p-4 text-sm"><summary className="cursor-pointer font-medium">{data.leaves.length} kali meninggalkan halaman ujian</summary><ul className="mt-2 space-y-1 text-muted-foreground">{data.leaves.map((leave, i) => <li key={i}>{time(leave.created_at)}, {LEFT[leave.kind]}</li>)}</ul></details>}
      <ReviewList review={data} mode="theirs" /></>}</div></SheetContent></Sheet></FileUrl>
}
