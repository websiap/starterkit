/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { useIsMobile } from '@/ui/use-mobile'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useAsOfDate } from '@/features/ledger/app/report-ui'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import { type AgingLine, type ArAging } from '../contract'
import { AGING_BUCKETS, AGING_LABELS } from '@/features/ledger/aging'

const COLUMNS: ReportColumn[] = [
  ...AGING_BUCKETS.map((bucket): ReportColumn => ({ id: bucket, header: AGING_LABELS[bucket], width: '8.5rem' })),
  { id: 'credit', header: <>Kredit belum<br />dialokasikan</>, label: 'Kredit belum dialokasikan', width: '8.5rem' },
  { id: 'total', header: 'Total', width: '9rem' },
]

const LINE_PAGE: Record<AgingLine['kind'], string> = { invoice: '/app/invoices', payment: '/app/payments', credit_note: '/app/credit-notes', opening: '/app/opening-balances' }

/** What the line is called in the report, and for copying. */
function lineLabel(line: AgingLine) {
  switch (line.kind) {
    case 'opening': return { text: 'Saldo awal', label: <span>Saldo awal</span> }
    case 'invoice': return { text: `${line.number} (jatuh tempo ${formatDate(line.due_date!)})`, label: <span>{line.number} <span className="text-xs text-muted-foreground">jatuh tempo {formatDate(line.due_date!)}</span></span> }
    case 'payment': return { text: `Pembayaran ${line.number} (kredit)`, label: <span>Pembayaran {line.number} <span className="text-xs text-muted-foreground">kredit belum dialokasikan</span></span> }
    case 'credit_note': return { text: `Nota kredit ${line.number} (kredit)`, label: <span>Nota kredit {line.number} <span className="text-xs text-muted-foreground">kredit belum dipakai</span></span> }
  }
}

/** /app/reports/ar-aging: what each customer owes by age of the due date, as of a date; open a customer for its documents. */
export default function ArAgingReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const asOf = useAsOfDate()
  // On a phone only the first amount column is in view: the total goes first.
  const columns = useIsMobile() ? [COLUMNS.at(-1)!, ...COLUMNS.slice(0, -1)] : COLUMNS
  const { data, isPending, error, refetch } = useQuery<ArAging>({ queryKey: [`/api/receivables/aging?${asOf.query}`], placeholderData: (previous) => previous })

  const rows: ReportRow[] = data?.customers.length ? [
    ...data.customers.map((customer): ReportRow => ({
      id: `c:${customer.contact_id}`, label: customer.name, kind: 'group', collapsed: true, values: { ...customer.amounts, total: customer.total },
      children: customer.lines.map((line): ReportRow => ({
        id: `${line.kind}:${line.id ?? `o${customer.contact_id}`}`, ...lineLabel(line), values: { [line.bucket]: line.amount, total: line.amount },
      })),
    })),
    { id: 'total', label: 'Total', kind: 'total', values: { ...data.amounts, total: data.total } },
  ] : []
  const show = (value: number) => value === 0 ? '' : format(value)
  const statement = (contact: string) => `/app/reports/customer-statement?contact=${contact}&from=${asOf.date.slice(0, 4)}-01-01&to=${asOf.date}`

  function open(row: ReportRow) {
    const [kind, id] = row.id.split(':') as [string, string]
    if (kind === 'c') navigate(statement(id))
    else if (kind in LINE_PAGE) navigate(kind === 'opening' ? LINE_PAGE.opening : `${LINE_PAGE[kind as AgingLine['kind']]}?view=${id}`)
  }

  return <div className="space-y-6">
    <PageHeader title="Umur piutang" description="Yang masih ditagih dari setiap pelanggan, dikelompokkan menurut lama lewat jatuh tempo. Buka pelanggan untuk melihat fakturnya; klik angka untuk membuka dokumen." />
    <ReportToolbar asOf={asOf} title="Umur piutang" numeric={(column) => column > 0} cells={() => reportCells(columns, rows, show, 'Pelanggan')} />
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat umur piutang." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <div className="w-0 min-w-full"><ReportTable columns={columns} rows={rows} format={show} labelHeader="Pelanggan" empty="Tidak ada piutang pada tanggal ini." onCellClick={open} /></div>}
    {data && data.customers.length > 0 && <p className="text-xs text-muted-foreground">Total harus sama dengan saldo akun piutang usaha pada tanggal ini. Saldo awal pelanggan dihitung di kolom di atas 90 hari; kredit belum dialokasikan (pembayaran lebih, nota kredit) mengurangi total.</p>}
  </div>
}
