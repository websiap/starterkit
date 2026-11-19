/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import { KIND_LABELS, TRANSACTION_KINDS, isIncoming, type BankAccountCard, type BankTransactionSummary } from '../contract'
import { NewTransactionMenu, useNewTransaction } from './new-transaction'
import { TransactionDrawer } from './TransactionDrawer'
import { TransactionSheet } from './TransactionSheet'

const FACET_IDS = ['kind'] as const
const EXTRA = ['from', 'to', 'account'] as const

/** /app/banking/transactions: every cash and bank transaction, with kind tabs, a period, and search; `?account=` keeps one account's, `?new=<kind>` opens a form. */
export default function TransactionList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<BankTransactionSummary>({ endpoint: '/api/bank-transactions', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const accounts = useQuery<{ items: BankAccountCard[] }>({ queryKey: ['/api/banking/accounts'] }).data?.items ?? []
  const view = useViewParam()
  const creating = useNewTransaction()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((transaction) => transaction.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const accountId = table.extra.account ? Number(table.extra.account) : null
  const account = accounts.find((candidate) => candidate.id === accountId)
  const tab = table.state.filters.kind?.length === 1 ? table.state.filters.kind[0]! : 'all'

  // Money in is positive and money out negative for the account shown (a transfer is out of its first account).
  const signed = (transaction: BankTransactionSummary) => {
    if (transaction.kind === 'transfer') return accountId === transaction.counter_account_id ? transaction.amount : -transaction.amount
    return isIncoming(transaction.kind) ? transaction.amount : -transaction.amount
  }

  const columns: Column<BankTransactionSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (transaction) => <div>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(transaction.id)}>{transaction.number}</button>
      <span className="block text-xs whitespace-nowrap text-muted-foreground sm:hidden">{formatDate(transaction.date)}</span>
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden sm:table-cell', cell: (transaction) => <span className="whitespace-nowrap">{formatDate(transaction.date)}</span> },
    { id: 'memo', header: 'Keterangan', cell: (transaction) => <div className="min-w-0">
      <span className="block max-w-24 truncate sm:max-w-64">{transaction.memo || transaction.contact_name || KIND_LABELS[transaction.kind]}</span>
      <span className="block max-w-24 truncate text-xs text-muted-foreground sm:max-w-64">{transaction.kind === 'transfer' ? `${transaction.account_name} → ${transaction.counter_account_name}` : transaction.counter_account_name}</span>
    </div> },
    { id: 'kind', header: 'Jenis', className: 'hidden md:table-cell', cell: (transaction) => <Badge variant="secondary" className="whitespace-nowrap">{KIND_LABELS[transaction.kind]}</Badge> },
    { id: 'account', header: 'Kas/bank', sortable: true, className: 'hidden lg:table-cell', cell: (transaction) => <span className="block max-w-40 truncate text-muted-foreground">{transaction.account_name}</span> },
    { id: 'amount', header: 'Jumlah', sortable: true, className: 'text-right', cell: (transaction) => {
      const value = signed(transaction)
      return <span className={`tabular-nums ${value < 0 ? '' : 'text-emerald-700 dark:text-emerald-400'}`}>{value < 0 ? `−${format(-value)}` : `+${format(value)}`}</span>
    } },
  ]

  const tsv = () => [['Nomor', 'Tanggal', 'Jenis', 'Kas/bank', 'Akun lawan', 'Kontak', 'Keterangan', 'Referensi', 'Jumlah'],
    ...items.map((transaction) => [transaction.number, transaction.date, KIND_LABELS[transaction.kind], transaction.account_name, transaction.counter_account_name, transaction.contact_name ?? '', transaction.memo, transaction.reference, transaction.amount])]

  return <div className="space-y-6">
    <PageHeader title="Transaksi kas & bank" description="Uang masuk dan keluar yang bukan penjualan atau pembelian, transfer antar akun, setoran modal, dan prive."
      actions={<>
        <CopyTsv rows={tsv} />
        <NewTransactionMenu onPick={creating.open} />
      </>} />
    <Tabs value={tab} onValueChange={(id) => table.update({ filters: { ...table.state.filters, kind: id === 'all' ? [] : [id] } })}>
      <TabsList className="max-w-full justify-start overflow-x-auto">
        <TabsTrigger value="all" className="flex-none">Semua</TabsTrigger>
        {TRANSACTION_KINDS.map((kind) => <TabsTrigger key={kind} value={kind} className="flex-none">{KIND_LABELS[kind]}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {accountId !== null && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ account: '' })}>Akun: {account ? account.name : accountId}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(transaction) => transaction.id} searchPlaceholder="Cari nomor, keterangan, kontak, akun…"
      empty="Belum ada transaksi kas atau bank. Catat uang masuk, uang keluar, atau transfer pertama." />
    <TransactionDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
    <TransactionSheet kind={creating.kind ?? 'money_in'} accountId={accountId ?? undefined} open={creating.kind !== null} onClose={creating.close}
      onSaved={(saved) => creating.saved(saved.id)} />
  </div>
}
