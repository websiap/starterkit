/** @jsxImportSource react */
import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Combobox } from '@/ui/Combobox'
import { EmptyState, PageHeader } from '@/ui/page'
import { normalBalance } from '../account-tree'
import type { Account, GeneralLedger } from '../contract'
import { accountOption } from './account-picker'
import { ReportToolbar, useReportPeriod } from './report-ui'
import { formatDate, sourceLink, useMoney } from './ui'

/** /app/reports/general-ledger: per account the opening balance, every entry with running balance, the closing balance. */
export default function GeneralLedgerReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const accountParam = report.params.get('account')
  const accountId = accountParam && /^\d+$/.test(accountParam) ? accountParam : null
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const { data, isPending, error, refetch } = useQuery<GeneralLedger>({
    queryKey: [`/api/ledger/reports/general-ledger?${report.query}${accountId ? `&account=${accountId}` : ''}`], placeholderData: (previous) => previous,
  })
  const selected = accounts.data?.items.find((account) => String(account.id) === accountId) ?? null
  const setAccount = (id: string | null) => report.setParams((current) => { const next = new URLSearchParams(current); if (id) next.set('account', id); else next.delete('account'); return next }, { replace: true })
  const side = (type: string, value: number) => format(normalBalance(type, value))

  const cells = () => [['Akun', 'Tanggal', 'Sumber', 'Keterangan', 'Debit', 'Kredit', 'Saldo'], ...(data?.accounts ?? []).flatMap((account) => [
    [`${account.code} ${account.name}`, '', '', 'Saldo awal', '', '', side(account.type, account.opening)],
    ...account.lines.map((line) => [`${account.code} ${account.name}`, line.date, line.number ?? sourceLink(line.source_type, line.source_id).label, line.memo, line.debit || '', line.credit || '', side(account.type, line.balance)]),
    [`${account.code} ${account.name}`, '', '', 'Saldo akhir', account.debit, account.credit, side(account.type, account.closing)],
  ])]

  return <div className="space-y-6">
    <PageHeader title="Buku besar" description="Setiap entri per akun dengan saldo berjalan. Klik sumber untuk membuka dokumennya. Saldo ditulis menurut sisi normal akun." />
    <ReportToolbar report={report} title="Buku besar" cells={cells} numeric={(column) => column >= 4}>
      <Combobox className="w-full sm:w-72" value={selected ? accountOption(selected) : null} clearable placeholder="Semua akun" aria-label="Akun"
        search={async (query) => (accounts.data?.items ?? []).filter((account) => `${account.code} ${account.name}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60).map(accountOption)}
        onChange={(option) => setAccount(option?.value ?? null)} />
    </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat buku besar." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : !data!.accounts.length ? <EmptyState title="Belum ada transaksi di periode ini." />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Tanggal</TableHead><TableHead>Sumber</TableHead><TableHead>Keterangan</TableHead>
              <TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Kredit</TableHead><TableHead className="text-right">Saldo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data!.accounts.map((account) => <Fragment key={account.account_id}>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableCell colSpan={6} className="font-semibold">
                  <Link to={`/app/accounts?view=${account.account_id}`} className="hover:underline"><span className="font-mono text-xs text-muted-foreground">{account.code}</span> {account.name}</Link>
                </TableCell>
              </TableRow>
              <TableRow className="text-muted-foreground">
                <TableCell>{formatDate(data!.from)}</TableCell><TableCell colSpan={4}>Saldo awal</TableCell>
                <TableCell className="text-right tabular-nums">{side(account.type, account.opening)}</TableCell>
              </TableRow>
              {account.lines.map((line) => {
                const source = sourceLink(line.source_type, line.source_id)
                return <TableRow key={line.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(line.date)}</TableCell>
                  <TableCell className="whitespace-nowrap">{source.href ? <Link to={source.href} className="hover:text-primary hover:underline">{line.number ?? source.label}</Link> : line.number ?? source.label}</TableCell>
                  <TableCell className="min-w-40 text-muted-foreground">{line.memo}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.debit ? format(line.debit) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.credit ? format(line.credit) : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{side(account.type, line.balance)}</TableCell>
                </TableRow>
              })}
              <TableRow className="font-medium">
                <TableCell>{formatDate(data!.to)}</TableCell><TableCell colSpan={2}>Saldo akhir</TableCell>
                <TableCell className="text-right tabular-nums">{format(account.debit)}</TableCell>
                <TableCell className="text-right tabular-nums">{format(account.credit)}</TableCell>
                <TableCell className="text-right tabular-nums">{side(account.type, account.closing)}</TableCell>
              </TableRow>
            </Fragment>)}
          </TableBody>
        </Table>
      </div>}
  </div>
}
