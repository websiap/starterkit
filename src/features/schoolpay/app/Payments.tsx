/** @jsxImportSource react */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Wallet } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { isStaff, type CashierList, type PaymentMethod, type TransactionRow } from '../contract'
import { Field } from './fields'
import { Money } from './labels'
import { ListDrawer } from './ListDrawer'
import { useMe } from './me'
import { printedLabel, useReceiptView } from './ReceiptPage'
import { ABOVE_ROW, ClickableRows, ROW_LINK } from './rows'

const EXTRA = ['from', 'to', 'metode', 'kasir'] as const
const ANY = 'any'
const FACETS = [{ id: 'status', title: 'Status', options: [{ value: 'sah', label: 'Sah' }, { value: 'batal', label: 'Dibatalkan' }] }]

const columnsFor = (open: (id: number) => void): Column<TransactionRow>[] => [
  { id: 'number', header: 'Nomor', sortable: true, cell: row => <><button type="button" data-row-link className={ROW_LINK} onClick={() => open(row.id)}>{row.number}</button>{row.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}<div className="text-xs text-muted-foreground md:hidden">{row.date} · {row.studentName}</div></> },
  { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: row => <span className="whitespace-nowrap">{row.date}</span> },
  { id: 'student', header: 'Siswa', className: 'hidden md:table-cell', cell: row => <Link className={`${ABOVE_ROW} underline-offset-4 hover:underline`} to={`/app/siswa/${row.studentId}`}>{row.studentName}</Link> },
  { id: 'method', header: 'Metode', className: 'hidden sm:table-cell', cell: row => row.methodName },
  { id: 'cashier', header: 'Petugas', className: 'hidden lg:table-cell', cell: row => row.recordedBy ?? '–' },
  { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: row => <Money value={row.total} className={row.voided ? 'text-muted-foreground line-through' : undefined} /> },
]

/** Transactions with filters and the total of those not voided; a number opens its receipt in a drawer (`?view=`). A kasir sees only their own. */
export default function Payments() {
  const { me, loading } = useMe()
  const table = useDataTable<TransactionRow>({ endpoint: '/api/schoolpay/payments', facets: ['status'], defaultSort: '-date', extra: EXTRA })
  const methods = useQuery<{ items: PaymentMethod[] }>({ queryKey: ['/api/schoolpay/methods'], enabled: isStaff(me?.role) })
  const cashiers = useQuery<CashierList>({ queryKey: ['/api/schoolpay/cashiers'], enabled: me?.role === 'bendahara' })
  const view = useViewParam()
  const receipt = useReceiptView(view.id)
  const columns = useMemo(() => columnsFor(view.open), [view.open])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (!isStaff(me?.role)) return <EmptyState title="Hanya untuk petugas" />
  const { extra, setExtra } = table
  const sum = (table.data as { sum?: number } | undefined)?.sum

  return (
    <div className="space-y-6">
      <PageHeader title="Transaksi" description={me.role === 'kasir' ? 'Transaksi yang Anda catat.' : 'Semua transaksi pembayaran.'}
        actions={<Button asChild><Link to="/app/kasir"><Wallet />Kasir</Link></Button>} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Dari tanggal" htmlFor="trx-from"><Input id="trx-from" type="date" className="w-40" value={extra.from} max={extra.to || undefined} onChange={(event) => setExtra({ from: event.target.value })} /></Field>
        <Field label="Sampai tanggal" htmlFor="trx-to"><Input id="trx-to" type="date" className="w-40" value={extra.to} min={extra.from || undefined} onChange={(event) => setExtra({ to: event.target.value })} /></Field>
        <Select value={extra.metode || ANY} onValueChange={(value) => setExtra({ metode: value === ANY ? '' : value })}>
          <SelectTrigger className="w-44" aria-label="Metode"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua metode</SelectItem>{methods.data?.items.map(m => <SelectItem key={m.id} value={String(m.id)}>{m.name}</SelectItem>)}</SelectContent>
        </Select>
        {me.role === 'bendahara' && (
          <Select value={extra.kasir || ANY} onValueChange={(value) => setExtra({ kasir: value === ANY ? '' : value })}>
            <SelectTrigger className="w-44" aria-label="Petugas"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={ANY}>Semua petugas</SelectItem>{cashiers.data?.items.map(c => <SelectItem key={c.userId} value={String(c.userId)}>{c.username}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {sum !== undefined && <p className="ml-auto text-sm text-muted-foreground">Jumlah (tanpa yang batal): <Money value={sum} className="text-base font-semibold text-foreground" /></p>}
      </div>
      <ClickableRows><DataTable table={table} columns={columns} facets={FACETS} rowKey={row => row.id} searchPlaceholder="Cari nomor, nama, atau NIS…" empty="Belum ada transaksi." /></ClickableRows>
      <ListDrawer view={view} rows={table.data?.items ?? []} loading={receipt.query.isLoading} error={receipt.query.error?.message}
        title={receipt.receipt && `Kuitansi ${receipt.receipt.number}`} status={receipt.receipt?.voided && <Badge variant="secondary">Batal</Badge>}
        subtitle={receipt.receipt && <>{receipt.receipt.studentName} · {printedLabel(receipt.receipt)} <Link className="underline underline-offset-4" to={`/app/kuitansi/${receipt.receipt.id}`}>Buka halaman</Link></>}
        actions={receipt.actions}>{receipt.body}</ListDrawer>
    </div>
  )
}
