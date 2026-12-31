/** @jsxImportSource react */
import { useState } from 'react'
import { Button } from '@/ui/components/button'
import { moveText, why, whyText, type Timetable } from '../../rules'
import { CARD } from '../bits'

const SHOWN = 8
/** Why blocks have no place, and which one lesson stands in the way. Blocks of a lesson with the same length are one row. */
export function Reasons({ timetable, blocks }: { timetable: Timetable; blocks: number[] }) {
  const [all, setAll] = useState(false), { model } = timetable, rows = new Map<string, number[]>()
  for (const b of blocks) { const { lesson, length } = model.blocks[b]!, key = `${lesson} ${length}`; rows.set(key, [...rows.get(key) ?? [], b]) }
  return <ul className={`${CARD} divide-y px-4 text-sm`}>{[...rows].slice(0, all ? undefined : SHOWN).map(([key, [b, ...more]]) => { const reason = why(timetable, b!); return <li key={key} className="py-3">{whyText(model, b!, reason)} {moveText(model, b!, reason)}{more.length > 0 && ` Berlaku untuk ${more.length + 1} pertemuan.`}</li> })}
    {!all && rows.size > SHOWN && <li className="py-2"><Button variant="ghost" size="sm" onClick={() => setAll(true)}>Tampilkan {rows.size - SHOWN} lainnya</Button></li>}</ul>
}
