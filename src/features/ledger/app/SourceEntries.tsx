/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { SourceEntry } from '../contract'
import { useMoney } from './ui'

/** The "Jurnal" tab of a document drawer: the entries it posted, base currency, each account opening its drawer. */
export function SourceEntries({ type, id, draft = false }: { type: string; id: number; draft?: boolean }) {
  const { format } = useMoney()
  const { data, isPending, error } = useQuery<{ items: SourceEntry[] }>({ queryKey: [`/api/ledger/entries?type=${type}&id=${id}`] })
  if (isPending) return <p className="text-sm text-muted-foreground">Memuat…</p>
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (data.items.length === 0) return <p className="text-sm text-muted-foreground">{draft ? 'Draf belum diposting, jadi belum ada entri jurnal.' : 'Tidak ada entri jurnal.'}</p>
  const debit = data.items.reduce((sum, entry) => sum + entry.debit, 0)
  const credit = data.items.reduce((sum, entry) => sum + entry.credit, 0)
  return <Table>
    <TableHeader>
      <TableRow><TableHead>Akun</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead></TableRow>
    </TableHeader>
    <TableBody>
      {data.items.map((entry) => <TableRow key={entry.line_no}>
        <TableCell className="min-w-40">
          <Link to={`/app/accounts?view=${entry.account_id}`} className="hover:underline"><span className="font-mono text-xs text-muted-foreground">{entry.account_code}</span> {entry.account_name}</Link>
          {entry.memo && <p className="text-xs text-muted-foreground">{entry.memo}</p>}
        </TableCell>
        <TableCell className="text-right tabular-nums">{entry.debit ? format(entry.debit) : ''}</TableCell>
        <TableCell className="text-right tabular-nums">{entry.credit ? format(entry.credit) : ''}</TableCell>
      </TableRow>)}
    </TableBody>
    <TableFooter>
      <TableRow><TableCell>Total</TableCell><TableCell className="text-right tabular-nums">{format(debit)}</TableCell><TableCell className="text-right tabular-nums">{format(credit)}</TableCell></TableRow>
    </TableFooter>
  </Table>
}
