/** @jsxImportSource react */
// "Cetak" (SPEC 12): one sheet per class, teacher, or room, or all classes in one large table. The address keeps what is
// printed, in the words of the board: `?draf=`, `?lihat=`, `?pilih=`.
import { useMemo, useState } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import type { DraftInfo } from '../../contract'
import { byId } from '../../data'
import { compile } from '../../rules'
import { Check, Chip, Empty, SELECT } from '../bits'
import { labelsOf } from '../board/labels'
import { useExcel } from '../export/excel'
import { SchoolPage } from '../Home'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { useTimetable, type Loaded } from '../timetables/load'
import { Paper } from './Paper'
import { CodeSheet, TableSheet, WeekSheet, type Print } from './Sheets'
import { tablePages, withLessons, type Kind } from './pages'

export default function Page() { return <SchoolPage><Opened /></SchoolPage> }

function Opened() {
  const { state } = useSchool(), links = useLinks(), [params] = useSearchParams(), info = byId(state.drafts, Number(params.get('draf'))), model = useMemo(() => compile(state), [state]), { loaded, error } = useTimetable(info, model)
  if (!info) return <Navigate to={links.timetables()} replace />
  if (error) return <Empty>{error.message}</Empty>
  return loaded ? <Printing info={info} loaded={loaded} /> : <Skeleton className="h-96 w-full" />
}

const WHAT: [Kind | 'all', string, string][] = [['class', 'kelas', 'Per kelas'], ['teacher', 'guru', 'Per guru'], ['room', 'ruang', 'Per ruang'], ['all', 'semua', 'Tabel semua kelas']]
const EVERY = { class: 'Semua kelas', teacher: 'Semua guru', room: 'Semua ruang' }

function Printing({ info, loaded: { state, timetable } }: { info: DraftInfo; loaded: Loaded }) {
  const links = useLinks(), excel = useExcel(), [params, setParams] = useSearchParams(), [colored, setColored] = useState(true)
  const labels = useMemo(() => labelsOf(state, timetable.model), [state, timetable]), people = useMemo(() => ({ class: withLessons(state, timetable, 'class'), teacher: withLessons(state, timetable, 'teacher'), room: withLessons(state, timetable, 'room') }), [state, timetable])
  const what = WHAT.find(([, name]) => name === params.get('lihat'))?.[0] ?? 'class', one = what === 'all' ? undefined : byId(people[what], Number(params.get('pilih')))
  const show = (name: string, id = 0) => setParams(now => { now.set('lihat', name); if (id) now.set('pilih', String(id)); else now.delete('pilih'); return now }, { replace: true })
  const sheets = useMemo(() => {
    const print: Print = { state, timetable, labels, info, colored }
    if (what !== 'all') return (one ? [one] : people[what]).map(item => <WeekSheet key={item.id} {...print} kind={what} item={item} />)
    const pages = tablePages(state, timetable)
    return pages.length ? [...pages.map((page, i) => <TableSheet key={i} {...print} page={page} number={i + 1} count={pages.length} />), <CodeSheet key="codes" {...print} />] : []
  }, [state, timetable, labels, info, colored, what, one, people])
  function print() {
    // The title is the name of the file when it is saved as PDF.
    const title = document.title, name = one?.name ?? (what === 'all' ? 'semua kelas' : EVERY[what].toLowerCase())
    document.title = `Jadwal ${state.about.school} ${name}`
    window.addEventListener('afterprint', () => { document.title = title }, { once: true })
    window.print()
  }
  return <div className="space-y-5"><PageHeader back={{ to: links.timetables(), label: 'Semua jadwal' }} title={`Cetak “${info.name}”`} description="Kertas A4. Untuk menyimpan sebagai PDF, pilih “Simpan sebagai PDF” di jendela cetak."
    actions={<><Button variant="outline" onClick={() => void excel(info)}><FileSpreadsheet />Unduh Excel</Button><Button disabled={!sheets.length} onClick={print}><Printer />Cetak</Button></>} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><div role="group" aria-label="Yang dicetak" className="flex flex-wrap gap-1.5">{WHAT.map(([key, name, label]) => <Chip key={key} on={what === key} disabled={key !== 'all' && !people[key].length} onClick={() => show(name)}>{label}</Chip>)}</div>
      {what !== 'all' && <select aria-label="Yang dipilih" className={`${SELECT} w-full bg-card sm:w-56`} value={one?.id ?? 0} onChange={event => show(params.get('lihat') ?? 'kelas', Number(event.target.value))}><option value={0}>{EVERY[what]} ({people[what].length})</option>{people[what].map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}
      <Check label="Berwarna" checked={colored} onChange={event => setColored(event.target.checked)} /></div>
    {sheets.length ? <><p className="text-sm text-muted-foreground">{what === 'all' ? `${sheets.length - 1} lembar jadwal dan satu lembar arti kode.` : `${sheets.length} lembar.`}{sheets.length > 1 && ' Di bawah ini contoh lembar pertama.'}</p><Paper wide={what === 'all'} preview={sheets[0]}>{sheets}</Paper></> : <Empty>{what === 'room' ? 'Belum ada pelajaran yang memakai ruang.' : 'Belum ada pelajaran yang mendapat tempat.'}</Empty>}</div>
}
