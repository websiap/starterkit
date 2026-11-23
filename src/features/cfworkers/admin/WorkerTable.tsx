/** @jsxImportSource react */
import { Cpu } from 'lucide-react'
import type { Worker } from '@/features/cfworkers/contract'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

export const deployed = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '–')

/** Workers with their custom domains and routes; `withAccount` adds the account column (the overview's tab). */
export function WorkerTable({ workers, withAccount = false, empty }: { workers: Worker[]; withAccount?: boolean; empty: string }) {
  return <Table>
    <TableHeader><TableRow><TableHead>Worker</TableHead><TableHead>Custom domain</TableHead><TableHead>Route</TableHead>{withAccount && <TableHead>Akun</TableHead>}<TableHead>Deploy terakhir</TableHead></TableRow></TableHeader>
    <TableBody>
      {workers.map((w) => <TableRow key={`${w.account_id}/${w.name}`}>
        <TableCell className="font-medium"><Cpu className="mr-1.5 inline size-4 text-muted-foreground" />{w.name}</TableCell>
        <TableCell className="text-sm">{w.domains.length ? w.domains.map((d) => <a key={d} className="block hover:underline" href={`https://${d}`} target="_blank" rel="noreferrer">{d}</a>) : <span className="text-muted-foreground">–</span>}</TableCell>
        <TableCell className="font-mono text-xs">{w.routes.length ? w.routes.map((r) => <div key={r}>{r}</div>) : <span className="text-muted-foreground">–</span>}</TableCell>
        {withAccount && <TableCell className="text-muted-foreground">{w.account_name}</TableCell>}
        <TableCell className="text-muted-foreground">{deployed(w.modified_on)}</TableCell>
      </TableRow>)}
      {!workers.length && <TableRow><TableCell colSpan={withAccount ? 5 : 4} className="py-8 text-center text-muted-foreground">{empty}</TableCell></TableRow>}
    </TableBody>
  </Table>
}
