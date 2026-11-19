/** @jsxImportSource react */
import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import type { JournalReport } from '../contract'
import { ReportToolbar, useReportPeriod } from './report-ui'
import { formatDate, sourceLink, useMoney } from './ui'

/** /app/reports/journal: every posted source in the period with its entries, in date order. */
export default function JournalReportPage() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const { data, isPending, error, refetch } = useQuery<JournalReport>({ queryKey: [`/api/ledger/reports/journal?${report.query}`], placeholderData: (previous) => previous })
  const sources = data?.sources ?? []
  const debit = sources.reduce((sum, source) => sum + source.lines.reduce((t, line) => t + line.debit, 0), 0)
  const credit = sources.reduce((sum, source) => sum + source.lines.reduce((t, line) => t + line.credit, 0), 0)

  const cells = () => [['Tanggal', 'Sumber', 'Kode', 'Akun', 'Keterangan', 'Debit', 'Kredit'], ...sources.flatMap((source) => source.lines.map((line) =>
    [source.date, source.number ?? sourceLink(source.source_type, source.source_id).label, line.code, line.name, line.memo || source.memo, line.debit || '', line.credit || '']))]

  return <div className="space-y-6">
    <PageHeader title="Jurnal" description="Semua entri jurnal dalam periode, dikelompokkan per dokumen sumber." />
    <ReportToolbar report={report} title="Jurnal" cells={cells} numeric={(column) => column >= 5} />
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat jurnal." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : !sources.length ? <EmptyState title="Belum ada transaksi di periode ini." />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Akun</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead></TableRow></TableHeader>
          <TableBody>
            {sources.map((source) => {
              const link = sourceLink(source.source_type, source.source_id)
              return <Fragment key={`${source.source_type}:${source.source_id}`}>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableCell colSpan={3}>
                    <span className="font-medium">{formatDate(source.date)}</span>{' · '}
                    {link.href ? <Link to={link.href} className="font-medium hover:text-primary hover:underline">{source.number ?? link.label}</Link> : source.number ?? link.label}
                    {source.memo && <span className="text-muted-foreground"> · {source.memo}</span>}
                  </TableCell>
                </TableRow>
                {source.lines.map((line, index) => <TableRow key={index}>
                  <TableCell className={line.credit ? 'pl-8' : undefined}><span className="font-mono text-xs text-muted-foreground">{line.code}</span> {line.name}
                    {line.memo && <p className="text-xs text-muted-foreground">{line.memo}</p>}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.debit ? format(line.debit) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.credit ? format(line.credit) : ''}</TableCell>
                </TableRow>)}
              </Fragment>
            })}
          </TableBody>
          <TableFooter><TableRow><TableCell>Total</TableCell><TableCell className="text-right tabular-nums">{format(debit)}</TableCell><TableCell className="text-right tabular-nums">{format(credit)}</TableCell></TableRow></TableFooter>
        </Table>
      </div>}
  </div>
}
