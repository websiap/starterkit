/** @jsxImportSource react */
// `/app/ujian/<exam>/rekap`: the scores on paper, each group on its own page (SPEC 13).
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardList } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { usePublicSettings } from '@/ui/site'
import type { ExamPage, ResultsPage } from '../../contract'
import { figures } from '../../stats'
import { NATIVE_SELECT } from '../bank/Fields'
import { number } from '../question/Review'
import { useClock, useWords } from '../words'
import { Letterhead, PrintPage, Signatures } from './Paper'

type Line = { name: string; number: string; group: string; score: number | null; absent: boolean }
export default function RecapPaper() {
  const { exam: id } = useParams(), path = `/api/ujian/exams/${id}`, exam = useQuery<ExamPage>({ queryKey: [path] }), results = useQuery<ResultsPage>({ queryKey: [`${path}/results`] }), words = useWords(), [only, setOnly] = useState<string | null>(null)
  const lines: Line[] = results.data ? [...results.data.rows.map(row => ({ ...row, absent: false })), ...results.data.absent.map(row => ({ ...row, score: null, absent: true }))] : []
  const groups = [...new Set(lines.map(line => line.group))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b, 'id', { numeric: true })), error = exam.error ?? results.error, title = (group: string) => group || `Tanpa ${words.group.toLowerCase()}`
  return <PrintPage back={{ to: `/app/ujian/${id}?bagian=hasil`, label: 'Kembali ke hasil' }} title="Rekap nilai" description={exam.data?.exam.title} ready={!!exam.data && lines.length > 0}
    controls={groups.length > 1 && <select className={`${NATIVE_SELECT} max-w-60`} aria-label={words.group} value={only ?? '*'} onChange={event => setOnly(event.target.value === '*' ? null : event.target.value)}><option value="*">Semua {words.group.toLowerCase()}</option>{groups.map(group => <option key={group} value={group}>{title(group)}</option>)}</select>}
    note={groups.length > 1 && only === null && `Setiap ${words.group.toLowerCase()} mulai di lembar baru.`}>
    {error && !(exam.data && results.data) ? <EmptyState icon={ClipboardList} title={error.message} /> : !exam.data || !results.data ? <Skeleton className="h-96" /> : !lines.length ? <EmptyState icon={ClipboardList} title="Belum ada nilai untuk dicetak." />
      : groups.filter(group => only === null || group === only).map(group => <GroupPage key={group} page={exam.data} title={groups.length > 1 || group ? title(group) : null} lines={lines.filter(line => line.group === group)} />)}
  </PrintPage>
}

function GroupPage({ page: { exam, owner }, title, lines }: { page: ExamPage; title: string | null; lines: Line[] }) {
  const words = useWords(), { date } = useClock(), city = usePublicSettings()['ujian.city'], { pass } = exam.settings, sums = figures(lines.flatMap(line => line.score ?? []), pass), numbered = lines.some(line => line.number)
  const say = ({ absent, score }: Line) => absent ? 'Tidak ikut' : score === null ? 'Menunggu koreksi' : pass === null ? '' : score >= pass ? 'Lulus' : 'Belum lulus'
  const facts: [string, string][] = [['Ujian', exam.title], ...(exam.subject ? [[words.subject, exam.subject] as [string, string]] : []), ...(title ? [[words.group, title] as [string, string]] : []), ...(pass === null ? [] : [['Nilai lulus', number(pass)] as [string, string]])]
  return <section>
    <Letterhead title="Rekap nilai ujian" facts={facts} />
    <table><thead><tr><th className="num w-[10mm]">No.</th>{numbered && <th className="w-[35mm]">Nomor</th>}<th>Nama</th><th className="num w-[20mm]">Nilai</th><th className="w-[36mm]">Keterangan</th></tr></thead>
      <tbody>{[...lines].sort((a, b) => a.name.localeCompare(b.name, 'id')).map((line, i) => <tr key={i}><td className="num">{i + 1}</td>{numbered && <td>{line.number}</td>}<td>{line.name}</td><td className="num">{line.score === null ? '–' : number(line.score)}</td><td>{say(line)}</td></tr>)}</tbody></table>
    <div className="whole">{sums && <p className="mt-[4mm]">Rata-rata {number(sums.average)}, tertinggi {number(sums.highest)}, terendah {number(sums.lowest)}{sums.passed !== null && `, lulus ${Math.round(sums.passed * 100)}%`}.</p>}
      <Signatures above={`${city ? `${city}, ` : ''}${date(Date.now())}`} role={words.teacher} names={[owner]} /></div>
  </section>
}
