/** @jsxImportSource react */
// `/app/pengawasan/<session>/hadir`: the list everybody signs (SPEC 13), for whoever may watch the session.
import { useQuery } from '@tanstack/react-query'
import { ClipboardList } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import type { WatchPage } from '../../contract'
import { useClock, useWords } from '../words'
import { Letterhead, PrintPage, Signatures } from './Paper'

const EMPTY = 25
type Line = { name: string; number: string; group: string }
/** Those expected, then who came besides them; for an open session nobody is known before it starts. */
function linesOf(page: WatchPage): Line[] {
  const seen = new Set(page.people.map(person => person.id)), more = page.rows.filter(row => row.participant === null || (!seen.has(row.participant) && seen.add(row.participant)))
  const list = [...page.people, ...more.sort((a, b) => a.name.localeCompare(b.name, 'id'))]
  return list.length ? list : Array.from({ length: EMPTY }, () => ({ name: '', number: '', group: '' }))
}
export default function Attendance() {
  const { session } = useParams(), { data, error } = useQuery<WatchPage>({ queryKey: [`/api/ujian/sessions/${session}/watch`] }), words = useWords(), { range } = useClock()
  const lines = data ? linesOf(data) : [], known = !!lines[0]?.name, has = (field: 'number' | 'group') => !known ? field === 'group' : lines.some(line => line[field])
  return <PrintPage back={{ to: `/app/pengawasan/${session}`, label: 'Kembali ke sesi' }} title="Daftar hadir" description={data && `${data.title}, ${data.name}`} ready={!!data} note={data && !known && `Sesi ini dibuka lewat tautan dan belum ada yang masuk, jadi barisnya kosong untuk ditulis tangan.`}>
    {error && !data ? <EmptyState icon={ClipboardList} title={error.message} description="Sesi ini mungkin sudah dihapus, atau kamu bukan pengawasnya." /> : !data ? <Skeleton className="h-96" /> : <section>
      <Letterhead title="Daftar hadir ujian" facts={[['Ujian', data.title], ['Sesi', data.name], ['Waktu', range(data.starts_at, data.until)], ['Ruang', data.room || '–'], ['Pengawas', data.proctors.join(', ') || '–']]} />
      <table><thead><tr><th className="num w-[10mm]">No.</th>{has('number') && <th className="w-[30mm]">Nomor</th>}<th>Nama</th>{has('group') && <th className="w-[30mm]">{words.group}</th>}<th className="w-[48mm]">Tanda tangan</th></tr></thead>
        <tbody>{lines.map((line, i) => <tr key={i} className="h-[9mm]"><td className="num">{i + 1}</td>{has('number') && <td>{line.number}</td>}<td>{line.name}</td>{has('group') && <td>{line.group}</td>}<td /></tr>)}</tbody></table>
      <div className="whole"><p className="mt-[5mm]">Hadir: ........ orang &nbsp;&nbsp;&nbsp; Tidak hadir: ........ orang</p><Signatures role="Pengawas" names={data.proctors.length ? data.proctors : ['']} /></div>
    </section>}
  </PrintPage>
}
