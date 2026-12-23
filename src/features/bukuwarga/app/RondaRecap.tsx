/** @jsxImportSource react */
import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import type { RondaRecap as Row } from '../contract'
import { Field, Load } from './bits'
import { useMe } from './me'
import { HouseLink } from './pay'

export default function RondaRecap() {
  const { today } = useMe()
  return today ? <View today={today} /> : null
}

function View({ today }: { today: string }) {
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/ronda', label: 'Ronda' }} title="Rekap ronda" description="Jumlah malam per rumah. Yang paling sering alpa di atas." />
    <div className="grid max-w-md grid-cols-2 gap-4">
      <Field label="Dari" htmlFor="from"><Input id="from" type="date" max={to} value={from} onChange={e => e.target.value && setFrom(e.target.value)} /></Field>
      <Field label="Sampai" htmlFor="to"><Input id="to" type="date" min={from} max={today} value={to} onChange={e => e.target.value && setTo(e.target.value)} /></Field>
    </div>
    <Load<{ items: Row[] }> url={`/api/bukuwarga/ronda/recap?from=${from}&to=${to}`}>{({ items }) => items.length === 0 ? <EmptyState icon={ListChecks} title="Belum ada kehadiran pada periode ini." />
      : <div className="overflow-x-auto rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>Rumah</TableHead><TableHead className="text-right">Hadir</TableHead><TableHead className="text-right">Izin</TableHead><TableHead className="text-right">Alpa</TableHead></TableRow></TableHeader>
        <TableBody>{items.map(row => <TableRow key={row.houseId}><TableCell className="whitespace-normal"><HouseLink id={row.houseId} number={row.houseNumber} /><div className="text-xs text-muted-foreground">{row.headName}</div></TableCell>
          {[row.hadir, row.izin, row.alpa].map((count, i) => <TableCell key={i} className="text-right tabular-nums">{count}</TableCell>)}</TableRow>)}</TableBody></Table></div>}</Load>
  </div>
}
