/** @jsxImportSource react */
// Rekap guru: every teacher's week in one table that sorts by any column.
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { recap, type Week } from '../../board'
import { openDays } from '../../data'
import { DAY_NAMES, type Timetable } from '../../rules'
import { Empty } from '../bits'
import { useSchool } from '../school'

type Column = { id: string; label: string; title?: string; of: (week: Week) => number }
export function Recap({ timetable, onTeacher }: { timetable: Timetable; onTeacher: (id: number) => void }) {
  const { state } = useSchool(), weeks = useMemo(() => recap(state, timetable), [state, timetable]), [sort, setSort] = useState({ by: 'name', down: false })
  if (!weeks.length) return <Empty>Belum ada guru.</Empty>
  const columns: Column[] = [
    ...openDays(state).map(day => ({ id: `d${day}`, label: DAY_NAMES[day]!.slice(0, 3), title: DAY_NAMES[day], of: ({ days }: Week) => days[day - 1]! })),
    { id: 'total', label: 'Jumlah', title: 'Jam di papan dari beban penuh', of: ({ total }) => total },
    { id: 'gaps', label: 'Kosong', title: 'Jam kosong di antara pelajaran', of: ({ gaps }) => gaps },
    ...(state.bells.length > 1 ? [{ id: 'bells', label: 'Hari dua pola', title: 'Hari dengan pelajaran di lebih dari satu pola jam', of: ({ bothBells }: Week) => bothBells }] : []),
    ...(state.sites.length > 1 ? [{ id: 'sites', label: 'Hari dua lokasi', title: 'Hari dengan pelajaran di lebih dari satu lokasi', of: ({ bothSites }: Week) => bothSites }] : []),
  ]
  const column = columns.find(({ id }) => id === sort.by), rows = [...weeks].sort((a, b) => ((column ? column.of(a) - column.of(b) : 0) || a.name.localeCompare(b.name, 'id') * (column && sort.down ? -1 : 1)) * (sort.down ? -1 : 1))
  const Arrow = sort.down ? ArrowDown : ArrowUp
  const head = (id: string, label: string, title?: string) => <button type="button" title={title} className="inline-flex items-center gap-0.5 font-medium whitespace-nowrap hover:underline" onClick={() => setSort(now => ({ by: id, down: now.by === id ? !now.down : id !== 'name' }))}>{label}{sort.by === id && <Arrow aria-hidden className="size-3" />}</button>
  const order = (id: string) => (sort.by === id ? sort.down ? 'descending' as const : 'ascending' as const : undefined)
  return <div className="relative overflow-x-auto rounded-xl border bg-card [contain:inline-size]"><table className="w-full text-sm">
    <thead className="bg-muted text-xs text-muted-foreground"><tr><th scope="col" aria-sort={order('name')} className="sticky left-0 z-[1] border-r bg-muted px-3 py-2 text-left">{head('name', 'Guru')}</th>{columns.map(({ id, label, title }) => <th key={id} scope="col" aria-sort={order(id)} className="px-2 py-2 text-right">{head(id, label, title)}</th>)}</tr></thead>
    <tbody className="divide-y">{rows.map(week => <tr key={week.id}><th scope="row" className="sticky left-0 z-[1] max-w-36 border-r bg-card px-3 py-2 text-left font-medium sm:max-w-56"><button type="button" className="block max-w-full truncate text-primary hover:underline" title={`Lihat jadwal ${week.name}`} onClick={() => onTeacher(week.id)}>{week.name}</button></th>
      {columns.map(({ id, of }) => <td key={id} className={`px-2 py-2 text-right whitespace-nowrap tabular-nums ${id === 'total' ? week.total > week.load ? 'font-semibold text-destructive' : '' : of(week) ? '' : 'text-muted-foreground'}`}>{id === 'total' ? `${week.total} / ${week.load}` : of(week) || '–'}</td>)}</tr>)}</tbody></table></div>
}
