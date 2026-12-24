/** @jsxImportSource react */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, FileQuestion, Plus, TriangleAlert, X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { TYPE_LABELS, type ExamItem, type ExamPage } from '../../contract'
import { failed } from '../bank/Ask'
import { BriefText } from '../question/RichText'
import { QuestionSheet } from '../results/KeyForm'
import { Picker } from './Picker'

export function Questions({ page }: { page: ExamPage }) {
  const { exam, items } = page
  const [params, setParams] = useSearchParams(), asked = params.get('soal'), shown = items.find(item => String(item.id) === asked), show = (item: ExamItem | null) => setParams(old => { const next = new URLSearchParams(old); next.delete('soal'); next.delete('kunci'); if (item) next.set('soal', String(item.id)); return next }, { replace: true })
  const [picking, setPicking] = useState(false), draft = exam.status === 'draft', off = items.filter(item => !item.usable).length, points = items.reduce((sum, item) => sum + item.points, 0)
  const arrange = (list: ExamItem[]) => void request(`/api/ujian/exams/${exam.id}/questions`, 'PUT', { ids: list.map(item => item.id) }).catch(failed)
  const move = (at: number, by: 1 | -1) => { const list = [...items]; [list[at], list[at + by]] = [list[at + by]!, list[at]!]; arrange(list) }
  const wake = async (item: ExamItem) => { await request(`/api/ujian/banks/${item.bank_id}/questions`, 'PATCH', { ids: [item.id], active: true }); await request(`/api/ujian/banks/${item.bank_id}`, 'PUT', { active: true }) }
  return <>
    {!items.length ? <EmptyState icon={FileQuestion} title="Belum ada soal" description="Pilih satu per satu, atau biarkan aplikasi mengambil acak dari bank." action={draft && <Button onClick={() => setPicking(true)}><Plus />Pilih soal dari bank</Button>} /> : <>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{items.length} soal, {points.toLocaleString('id-ID')} poin{draft ? '' : '. Setelah terbit, hanya kunci dan poinnya yang bisa dikoreksi.'}</p>{draft && <Button variant="outline" onClick={() => setPicking(true)}><Plus />Tambah soal</Button>}</div>
      {off > 0 && <p className="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm"><TriangleAlert className="size-4 shrink-0 text-warning" />{off} soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.</p>}
      <ol className="divide-y rounded-xl border bg-card">{items.map((item, i) => <li key={item.id} className="flex items-start gap-2 p-3 sm:gap-3 sm:p-4"><span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{i + 1}</span>
        <div className={cn('min-w-0 flex-1 space-y-1', !item.usable && 'opacity-60')}><button type="button" className="line-clamp-2 text-left break-words outline-none hover:underline focus-visible:underline" onClick={() => show(item)}><BriefText text={item.body} /></button><div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{[TYPE_LABELS[item.type], `${item.points.toLocaleString('id-ID')} poin`, item.passage_id && 'bacaan', item.audio_id && 'audio', item.bank].filter(Boolean).join(' · ')}</span>{!item.usable && <Badge variant="outline">Nonaktif</Badge>}</div></div>
        {draft && <>{!item.usable && item.mineBank && <Button variant="outline" size="sm" onClick={() => void wake(item).catch(failed)}>Aktifkan</Button>}
          <RowActions label={`Pilihan soal ${i + 1}`} actions={[{ label: 'Naikkan', icon: ArrowUp, hidden: i === 0, onSelect: () => move(i, -1) }, { label: 'Turunkan', icon: ArrowDown, hidden: i === items.length - 1, onSelect: () => move(i, 1) }, { label: 'Keluarkan dari ujian', icon: X, onSelect: () => arrange(items.filter(other => other.id !== item.id)) }]} /></>}</li>)}</ol></>}
    {shown && <QuestionSheet key={shown.id} page={page} item={shown} start={params.has('kunci')} onClose={() => show(null)} />}
    {picking && <Picker exam={exam} has={new Set(items.map(item => item.id))} onClose={() => setPicking(false)} />}
  </>
}
