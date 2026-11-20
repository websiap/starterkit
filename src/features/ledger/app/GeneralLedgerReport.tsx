/** @jsxImportSource react */
import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Filter, X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { normalBalance } from '../account-tree'
import type { Account, GeneralLedger } from '../contract'
import { accountOption } from './account-picker'
import { ReportToolbar, useReportPeriod } from './report-ui'
import { formatDate, SOURCE_TYPES, sourceLink, useMoney } from './ui'

const list = (value: string | null) => (value ?? '').split(',').filter(Boolean)
const searchContacts = async (q: string): Promise<ComboboxOption[]> =>
  (await request<{ items: { id: number; label: string; description?: string }[] }>(`/api/contacts/search?${new URLSearchParams({ q })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))

/**
 * /app/reports/general-ledger: per account the opening balance, every entry with running balance, the closing balance.
 * `?account=1,2` (several accounts), `?contact=` and `?source=invoice,bill` narrow it; the balances follow the filters.
 */
export default function GeneralLedgerReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const accountIds = list(report.params.get('account')).filter((id) => /^\d+$/.test(id))
  const sources = list(report.params.get('source'))
  const contactParam = report.params.get('contact')
  const contactId = contactParam && /^\d+$/.test(contactParam) ? contactParam : null
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const contact = useQuery<{ id: number; display_name: string }>({ queryKey: [`/api/contacts/${contactId}`], enabled: contactId !== null })
  const filters = `${accountIds.length ? `&account=${accountIds.join(',')}` : ''}${contactId ? `&contact=${contactId}` : ''}${sources.length ? `&source=${sources.join(',')}` : ''}`
  const { data, isPending, error, refetch } = useQuery<GeneralLedger>({
    queryKey: [`/api/ledger/reports/general-ledger?${report.query}${filters}`], placeholderData: (previous) => previous,
  })
  const selected = accountIds.map((id) => accounts.data?.items.find((account) => String(account.id) === id)).filter((account): account is Account => !!account)
  const setParam = (key: string, value: string | null) => report.setParams((current) => { const next = new URLSearchParams(current); if (value) next.set(key, value); else next.delete(key); return next }, { replace: true })
  const side = (type: string, value: number) => format(normalBalance(type, value))

  const cells = () => [['Akun', 'Tanggal', 'Sumber', 'Keterangan', 'Debit', 'Kredit', 'Saldo'], ...(data?.accounts ?? []).flatMap((account) => [
    [`${account.code} ${account.name}`, '', '', 'Saldo awal', '', '', side(account.type, account.opening)],
    ...account.lines.map((line) => [`${account.code} ${account.name}`, line.date, line.number ?? sourceLink(line.source_type, line.source_id).label, line.memo, line.debit || '', line.credit || '', side(account.type, line.balance)]),
    [`${account.code} ${account.name}`, '', '', 'Saldo akhir', account.debit, account.credit, side(account.type, account.closing)],
  ])]
  const notes = [
    ...(selected.length ? [`Akun: ${selected.map((account) => account.code).join(', ')}`] : []),
    ...(contact.data ? [`Kontak: ${contact.data.display_name}`] : []),
    ...(sources.length ? [`Sumber: ${sources.map((type) => sourceLink(type, 0).label.replace(/ #0$/, '')).join(', ')}`] : []),
  ]

  return <div className="space-y-6">
    <PageHeader title="Buku besar" description="Setiap entri per akun dengan saldo berjalan. Klik sumber untuk membuka dokumennya. Saldo ditulis menurut sisi normal akun. Filter akun, kontak, dan sumber juga membatasi saldonya." />
    <ReportToolbar report={report} title="Buku besar" notes={notes} cells={cells} numeric={(column) => column >= 4}>
      <Combobox className="w-full sm:w-64" value={null} placeholder={selected.length ? 'Tambah akun…' : 'Semua akun'} aria-label="Akun"
        search={async (query) => (accounts.data?.items ?? []).filter((account) => !accountIds.includes(String(account.id)) && `${account.code} ${account.name}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60).map(accountOption)}
        onChange={(option) => { if (option) setParam('account', [...accountIds, option.value].join(',')) }} />
      <Combobox className="w-full sm:w-56" value={contactId ? { value: contactId, label: contact.data?.display_name ?? '…' } : null} clearable placeholder="Semua kontak" aria-label="Kontak"
        search={searchContacts} onChange={(option) => setParam('contact', option?.value ?? null)} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Filter />Sumber{sources.length ? ` (${sources.length})` : ''}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
          {SOURCE_TYPES.map((type) => <DropdownMenuCheckboxItem key={type} checked={sources.includes(type)} onSelect={(event) => event.preventDefault()}
            onCheckedChange={(on) => setParam('source', (on ? [...sources, type] : sources.filter((have) => have !== type)).join(','))}>{sourceLink(type, 0).label}</DropdownMenuCheckboxItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </ReportToolbar>
    {(selected.length > 0 || sources.length > 0) && <div className="flex flex-wrap gap-2">
      {selected.map((account) => <Badge key={account.id} variant="secondary" className="gap-1">
        {account.code} {account.name}
        <button type="button" aria-label={`Hapus ${account.name}`} onClick={() => setParam('account', accountIds.filter((id) => id !== String(account.id)).join(','))}><X className="size-3" /></button>
      </Badge>)}
      {sources.map((type) => <Badge key={type} variant="secondary" className="gap-1">
        {sourceLink(type, 0).label.replace(/ #0$/, '')}
        <button type="button" aria-label={`Hapus ${type}`} onClick={() => setParam('source', sources.filter((have) => have !== type).join(','))}><X className="size-3" /></button>
      </Badge>)}
    </div>}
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
