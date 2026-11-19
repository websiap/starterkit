/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { ContactHit } from '@/features/contacts/contract'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import { type CustomerStatement } from '../contract'
import { AGING_LABELS } from '@/features/ledger/aging'

const searchCustomers = async (q: string): Promise<ComboboxOption[]> =>
  (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q, kind: 'customer' })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

/** /app/reports/customer-statement?contact=: every entry on one customer's receivable in the period, with a running balance; printable. */
export default function CustomerStatementReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const contact = Number(report.params.get('contact'))
  const chosen = Number.isSafeInteger(contact) && contact > 0
  const { data, isPending, error, refetch } = useQuery<CustomerStatement>({ queryKey: [`/api/receivables/statement?contact=${contact}&${report.query}`], enabled: chosen, placeholderData: (previous) => previous })
  const statement = data && data.customer.id === contact ? data : undefined
  const choose = (option: ComboboxOption | null) => report.setParams((current) => {
    const next = new URLSearchParams(current)
    if (option) next.set('contact', option.value); else next.delete('contact')
    return next
  }, { replace: true })
  const show = (value: number) => value === 0 ? '' : format(value)

  const cells = () => {
    if (!statement) return []
    const rows: (string | number)[][] = [['Tanggal', 'Dokumen', 'Keterangan', 'Debit', 'Kredit', 'Saldo'],
      [formatDate(statement.from), '', 'Saldo awal', '', '', format(statement.opening)],
      ...statement.lines.map((line) => [formatDate(line.date), line.number ?? sourceLink(line.source_type, line.source_id).label, line.memo || sourceLink(line.source_type, line.source_id).label, show(line.debit), show(line.credit), format(line.balance)]),
      [formatDate(statement.to), '', 'Saldo akhir', show(statement.debit), show(statement.credit), format(statement.closing)]]
    if (statement.open) {
      rows.push(['', '', 'Rincian saldo akhir', '', '', ''])
      for (const line of statement.open.lines) rows.push([formatDate(line.date), line.number, line.kind === 'invoice' ? `${AGING_LABELS[line.bucket as keyof typeof AGING_LABELS]}, jatuh tempo ${formatDate(line.due_date!)}` : line.kind === 'opening' ? 'Saldo awal yang masih terbuka' : 'Kredit belum dialokasikan', line.amount > 0 ? show(line.amount) : '', line.amount < 0 ? show(-line.amount) : '', ''])
    }
    return rows
  }
  const notes = statement ? [statement.customer.name, ...statement.customer.address.split('\n').filter(Boolean), ...(statement.customer.npwp ? [`NPWP ${statement.customer.npwp}`] : [])] : []

  return <div className="space-y-6">
    <PageHeader title="Rekening pelanggan" description="Semua faktur, pembayaran, nota kredit, dan penghapusan piutang satu pelanggan dalam periode, beserta saldo berjalannya." />
    <ReportToolbar report={report} title={statement ? `Rekening pelanggan ${statement.customer.name}` : 'Rekening pelanggan'} notes={notes} cells={cells} numeric={(column) => column >= 3}>
      <Combobox id="statement-customer" className="w-64" value={statement ? { value: String(contact), label: statement.customer.name } : chosen ? { value: String(contact), label: '…' } : null} onChange={choose}
        search={searchCustomers} placeholder="Pilih pelanggan" aria-label="Pelanggan" />
    </ReportToolbar>
    {!chosen ? <EmptyState title="Pilih pelanggan." description="Pilih pelanggan di atas untuk melihat rekeningnya." />
      : isPending && !statement ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat rekening pelanggan." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : statement && <>
        <div className="rounded-lg border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="hidden sm:table-cell">Tanggal</TableHead><TableHead>Dokumen</TableHead><TableHead className="hidden md:table-cell">Keterangan</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Debit</TableHead><TableHead className="hidden text-right sm:table-cell">Kredit</TableHead><TableHead className="text-right sm:hidden">Mutasi</TableHead><TableHead className="text-right">Saldo</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={2} className="font-medium sm:hidden">Saldo awal</TableCell><TableCell colSpan={4} className="hidden font-medium sm:table-cell md:hidden">Saldo awal</TableCell><TableCell colSpan={5} className="hidden font-medium md:table-cell">Saldo awal</TableCell><TableCell className="text-right tabular-nums font-medium">{format(statement.opening)}</TableCell></TableRow>
              {statement.lines.map((line, index) => {
                const link = sourceLink(line.source_type, line.source_id)
                return <TableRow key={index}>
                  <TableCell className="hidden whitespace-nowrap sm:table-cell">{formatDate(line.date)}</TableCell>
                  <TableCell className="whitespace-normal">{link.href ? <Link className="underline-offset-2 hover:underline" to={link.href}>{line.number ?? link.label}</Link> : (line.number ?? link.label)}
                    <div className="text-xs text-muted-foreground">{link.label}<span className="sm:hidden"> · {formatDate(line.date)}</span></div></TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{line.memo}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{show(line.debit)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{show(line.credit)}</TableCell>
                  <TableCell className="text-right tabular-nums sm:hidden">{format(line.debit - line.credit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(line.balance)}</TableCell>
                </TableRow>
              })}
              {!statement.lines.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">Tidak ada transaksi pada periode ini.</TableCell></TableRow>}
            </TableBody>
            <TableFooter><TableRow>
              <TableCell colSpan={2} className="sm:hidden">Saldo akhir</TableCell><TableCell colSpan={2} className="hidden sm:table-cell md:hidden">Saldo akhir</TableCell><TableCell colSpan={3} className="hidden md:table-cell">Saldo akhir</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{format(statement.debit)}</TableCell><TableCell className="hidden text-right tabular-nums sm:table-cell">{format(statement.credit)}</TableCell>
              <TableCell className="text-right tabular-nums">{format(statement.closing)}</TableCell>
            </TableRow></TableFooter>
          </Table>
        </div>
        {statement.open && <section className="space-y-2">
          <h2 className="text-sm font-medium">Rincian saldo akhir ({formatDate(statement.to)})</h2>
          <div className="rounded-lg border">
            <Table>
              <TableBody>
                {statement.open.lines.map((line) => <TableRow key={`${line.kind}:${line.id ?? 'opening'}`}>
                  <TableCell>{line.kind === 'opening' ? 'Saldo awal' : line.number}</TableCell>
                  <TableCell className="whitespace-normal text-muted-foreground">{line.kind === 'invoice' ? `${AGING_LABELS[line.bucket as keyof typeof AGING_LABELS]} · jatuh tempo ${formatDate(line.due_date!)}` : line.kind === 'opening' ? 'Saldo awal yang masih terbuka' : 'Kredit belum dialokasikan'}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(line.amount)}</TableCell>
                </TableRow>)}
              </TableBody>
            </Table>
          </div>
        </section>}
      </>}
  </div>
}
