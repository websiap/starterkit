/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Copy, Eye, Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { ExpenseSummary } from '../contract'
import { ExpenseDrawer } from './ExpenseDrawer'

const EXTRA = ['from', 'to', 'contact'] as const

/** /app/expenses: expenses paid at once, with search and a period; a row opens its drawer (`?view=`). `?contact=` shows one payee's. */
export default function ExpenseList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<ExpenseSummary>({ endpoint: '/api/expenses', facets: [], defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((expense) => expense.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const payee = table.extra.contact ? items[0]?.contact_name ?? 'penerima ini' : null

  const columns: Column<ExpenseSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (expense) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(expense.id)}>{expense.number}</button> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden sm:table-cell', cell: (expense) => <span className="whitespace-nowrap">{formatDate(expense.date)}</span> },
    { id: 'contact', header: 'Penerima', sortable: true, cell: (expense) => <div className="min-w-0">
      <span className="block max-w-28 truncate sm:max-w-56">{expense.contact_name ?? <span className="text-muted-foreground">—</span>}</span>
      {expense.reference && <span className="block max-w-28 truncate text-xs text-muted-foreground sm:max-w-56">{expense.reference}</span>}
    </div> },
    { id: 'account', header: 'Dibayar dari', sortable: true, className: 'hidden lg:table-cell', cell: (expense) => <span className="block max-w-48 truncate text-muted-foreground">{expense.payment_account_name}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: (expense) => <span className="tabular-nums">{format(expense.total)}</span> },
  ]

  const tsv = () => [['Nomor', 'Tanggal', 'Penerima', 'Referensi', 'Dibayar dari', 'Total'],
    ...items.map((expense) => [expense.number, expense.date, expense.contact_name ?? '', expense.reference, expense.payment_account_name, expense.total])]

  return <div className="space-y-6">
    <PageHeader title="Pengeluaran" description="Biaya yang dibayar langsung dari kas atau bank, tanpa tagihan: tidak ada utang yang tersisa."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/expenses/new?contact=${table.extra.contact}` : '/app/expenses/new'}><Plus />Pengeluaran baru</Link></Button>
      </>} />
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {payee && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Penerima: {payee}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(expense) => expense.id} searchPlaceholder="Cari nomor, penerima, referensi, rekening…"
      empty="Belum ada pengeluaran. Catat biaya pertama yang dibayar dari kas atau bank."
      actions={(expense) => <RowActions label={`Aksi untuk ${expense.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(expense.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/expenses/${expense.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/expenses/new?from=${expense.id}` },
      ]} />} />
    <ExpenseDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
