/** @jsxImportSource react */
// Unavailable times (SPEC 6): days by periods of one pattern. Marks are clock times, so they hold for every pattern.
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { clock } from '../../bells'
import type { FullBell } from '../../contract'
import { orderOf, periodsOf } from '../../data'
import { DAY_NAMES, type Mark } from '../../rules'
import { cycle, markAt, only, type Free } from '../../times'
import { Chip } from '../bits'
import { useSchool } from '../school'

const WORDS: Record<Free, string> = { free: 'bisa', avoid: 'sebaiknya jangan', no: 'tidak bisa' }
const LOOK: Record<Free, string> = { free: 'bg-background text-muted-foreground hover:bg-accent', avoid: 'border-warning bg-warning/15 text-warning', no: 'border-destructive bg-destructive/15 text-destructive line-through' }

/** `bells` are the patterns to look through: a class has its own only. `onChange` gets how to change the latest marks. */
export function TimesGrid({ marks, bells, onChange }: { marks: Mark[]; bells: FullBell[]; onChange: (change: (marks: Mark[]) => Mark[]) => unknown }) {
  const { state } = useSchool(), [picked, setPicked] = useState(bells[0]?.id)
  const bell = bells.find(({ id }) => id === picked) ?? bells[0]
  if (!bell) return null
  const days = orderOf(state).filter(day => periodsOf(bell, day).length), most = Math.max(0, ...days.map(day => periodsOf(bell, day).length))
  const span = (day: number, i: number) => { const period = periodsOf(bell, day)[i]!; return { day, start: period.start, end: period.end } }
  const wholeDay = (day: number) => onChange(now => cycle(now, [{ day, start: 0, end: 1440 }], periodsOf(bell, day).map((_, i) => span(day, i))))
  const column = (i: number) => onChange(now => cycle(now, days.filter(day => periodsOf(bell, day)[i]).map(day => span(day, i))))
  const head = 'min-h-8 w-full rounded px-1 text-xs font-medium hover:bg-accent'
  return <div className="space-y-2">
    {bells.length > 1 && <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><span>Lihat jam pola</span>{bells.map(item => <Chip key={item.id} on={item === bell} className="text-xs" onClick={() => setPicked(item.id)}>{item.name}</Chip>)}
      <span className="ml-2">Jam lain tidak bisa:</span>{bells.map(item => <Button key={item.id} type="button" variant="outline" size="sm" className="text-xs" onClick={() => { setPicked(item.id); onChange(() => only(item)) }}>Hanya {item.name}</Button>)}</div>}
    <div className="overflow-x-auto rounded-lg border bg-background"><table className="w-full text-xs"><thead><tr className="border-b"><th className="p-1 text-left font-medium text-muted-foreground">Hari</th>
      {Array.from({ length: most }, (_, i) => <th key={i} className="p-0.5"><button type="button" className={head} aria-label={`Jam ${i + 1} semua hari`} onClick={() => column(i)}>{i + 1}</button></th>)}</tr></thead>
      <tbody>{days.map(day => <tr key={day} className="border-b last:border-0"><th scope="row" className="p-0.5"><button type="button" className={cn(head, 'text-left')} aria-label={`${DAY_NAMES[day]} sehari penuh`} onClick={() => wholeDay(day)}>{DAY_NAMES[day]}</button></th>
        {Array.from({ length: most }, (_, i) => { const period = periodsOf(bell, day)[i]; if (!period) return <td key={i} className="bg-muted/40" />
          const value = markAt(marks, span(day, i))
          return <td key={i} className="p-0.5"><button type="button" title={`${clock(period.start)}–${clock(period.end)}, ${WORDS[value]}`} aria-label={`${DAY_NAMES[day]} jam ${i + 1}, ${WORDS[value]}`} className={cn('h-8 w-full min-w-11 rounded border tabular-nums', LOOK[value])} onClick={() => onChange(now => cycle(now, [span(day, i)]))}>{clock(period.start)}</button></td> })}</tr>)}</tbody></table></div>
    <p className="text-xs text-muted-foreground">Klik sekali: <span className="font-medium text-warning">sebaiknya jangan</span>. Klik lagi: <span className="font-medium text-destructive">tidak bisa</span>. Klik nama hari atau nomor jam untuk seluruh barisnya.{bells.length > 1 && ' Berlaku juga untuk pola jam lain di waktu yang sama.'}</p>
  </div>
}
