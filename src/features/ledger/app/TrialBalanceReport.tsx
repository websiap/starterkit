/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { accountType, ROOT_LABELS } from '../account-types'
import { ROOT_ORDER } from '../account-tree'
import type { TrialBalance, TrialBalanceRow } from '../contract'
import { ReportToolbar, useReportPeriod } from './report-ui'
import { useMoney } from './ui'

const COLUMNS: ReportColumn[] = [
  { id: 'openDebit', header: <>Saldo awal<br />Debit</>, label: 'Saldo awal debit', width: '7.5rem' },
  { id: 'openCredit', header: <>Saldo awal<br />Kredit</>, label: 'Saldo awal kredit', width: '7.5rem' },
  { id: 'debit', header: <>Mutasi<br />Debit</>, label: 'Mutasi debit', width: '7.5rem' },
  { id: 'credit', header: <>Mutasi<br />Kredit</>, label: 'Mutasi kredit', width: '7.5rem' },
  { id: 'closeDebit', header: <>Saldo akhir<br />Debit</>, label: 'Saldo akhir debit', width: '7.5rem' },
  { id: 'closeCredit', header: <>Saldo akhir<br />Kredit</>, label: 'Saldo akhir kredit', width: '7.5rem' },
]

const valuesOf = (rows: Pick<TrialBalanceRow, 'opening' | 'debit' | 'credit' | 'closing'>[]) => {
  const total = (pick: (row: TrialBalanceRow) => number) => rows.reduce((sum, row) => sum + pick(row as TrialBalanceRow), 0)
  return {
    openDebit: total((r) => Math.max(r.opening, 0)), openCredit: total((r) => Math.max(-r.opening, 0)),
    debit: total((r) => r.debit), credit: total((r) => r.credit),
    closeDebit: total((r) => Math.max(r.closing, 0)), closeCredit: total((r) => Math.max(-r.closing, 0)),
  }
}

/** /app/reports/trial-balance: every account's opening, movements, and closing in a period; amounts open the general ledger. */
export default function TrialBalanceReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const report = useReportPeriod()
  const zero = report.params.get('zero') === '1'
  const { data, isPending, error, refetch } = useQuery<TrialBalance>({ queryKey: [`/api/ledger/reports/trial-balance?${report.query}${zero ? '&zero=1' : ''}`], placeholderData: (previous) => previous })

  const rows: ReportRow[] = data ? [
    ...ROOT_ORDER.flatMap((root): ReportRow[] => {
      const accounts = data.rows.filter((row) => accountType(row.type)?.root === root)
      if (!accounts.length) return []
      return [{ id: root, label: ROOT_LABELS[root], kind: 'group', values: valuesOf(accounts), children: accounts.map((row) => ({ id: String(row.account_id), code: row.code, label: row.name, text: `${row.code} ${row.name}`, values: valuesOf([row]) })) }]
    }),
    { id: 'total', label: 'Total', kind: 'total', values: valuesOf(data.rows) },
  ] : []
  const show = (value: number) => value === 0 ? '' : format(value)
  const balanced = data ? data.rows.reduce((sum, row) => sum + row.closing, 0) === 0 : true

  return <div className="space-y-6">
    <PageHeader title="Neraca saldo" description="Saldo awal, mutasi, dan saldo akhir setiap akun dalam periode. Klik angka untuk melihat buku besarnya." />
    <ReportToolbar report={report} title="Neraca saldo" numeric={(column) => column > 0}
      cells={() => reportCells(COLUMNS, rows, (value) => show(value))}>
      <div className="flex items-center gap-2">
        <Switch id="tb-zero" checked={zero} onCheckedChange={(on) => report.setParams((current) => { const next = new URLSearchParams(current); if (on) next.set('zero', '1'); else next.delete('zero'); return next }, { replace: true })} />
        <Label htmlFor="tb-zero" className="font-normal">Akun bersaldo nol</Label>
      </div>
    </ReportToolbar>
    {!balanced && <p className="text-sm text-destructive">Total debit dan kredit tidak sama. Hubungi pengembang: ini tidak seharusnya terjadi.</p>}
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat neraca saldo." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={COLUMNS} rows={data!.rows.length ? rows : []} format={show} empty="Belum ada transaksi."
        onCellClick={(row) => { if (/^\d+$/.test(row.id)) navigate(`/app/reports/general-ledger?account=${row.id}&${report.query}`) }} />}
  </div>
}
