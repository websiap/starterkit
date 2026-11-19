/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange, type DateRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { accountType, ROOT_LABELS } from '../account-types'
import { normalBalance } from '../account-tree'
import type { Account, AccountEntries } from '../contract'
import { deleteBlocker } from './account-actions'
import { formatDate, sourceLink, useBooksState, useMoney } from './ui'

const PAGE_SIZE = 50

/** One account: its details and balance, and its entries in a period with running balances. */
export function AccountDrawer({ id, accounts, onClose, onEdit, onAddChild, onToggle, onDelete, onPrevious, onNext }: {
  id: number | null
  accounts: readonly Account[]
  onClose: () => void
  onEdit: (account: Account) => void
  onAddChild: (account: Account) => void
  onToggle: (account: Account) => void
  onDelete: (account: Account) => void
  onPrevious?: () => void
  onNext?: () => void
}) {
  const { format } = useMoney()
  const { data, isPending, error, refetch } = useQuery<Account>({ queryKey: [`/api/ledger/accounts/${id}`], enabled: id !== null })
  const account = data && data.id === id ? data : undefined
  const parent = account ? accounts.find((other) => other.id === account.parent_id) : undefined
  const type = account ? accountType(account.type) : undefined
  const blocker = account ? deleteBlocker(account) : null

  return <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide
    loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
    title={account ? <><span className="font-mono text-muted-foreground">{account.code}</span> {account.name}</> : ''}
    subtitle={type ? `${ROOT_LABELS[type.root]} · ${type.label}` : undefined}
    status={account && <>
      {!account.active && <Badge variant="outline">Nonaktif</Badge>}
      {account.system_key && <Badge variant="secondary">Akun sistem</Badge>}
    </>}
    actions={account && <>
      <Button size="sm" variant="outline" onClick={() => onEdit(account)}><Pencil />Ubah</Button>
      <RowActions label={`Aksi untuk ${account.name}`} actions={[
        { label: 'Tambah sub-akun', icon: Plus, onSelect: () => onAddChild(account), disabled: account.entries > 0 },
        { label: account.active ? 'Nonaktifkan' : 'Aktifkan', icon: account.active ? Ban : CheckCircle2, onSelect: () => onToggle(account), disabled: !!account.system_key && account.active },
      ]} danger={[{ label: blocker ? `Hapus (${blocker.toLowerCase()})` : 'Hapus', icon: Trash2, onSelect: () => onDelete(account), disabled: !!blocker }]} />
    </>}
    tabs={account ? [
      { id: 'detail', label: 'Detail', content: <div className="space-y-6">
        <div className="rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">Saldo ({type?.normal === 'credit' ? 'normal kredit' : 'normal debit'})</p>
          <p className="text-2xl font-semibold tabular-nums">{format(normalBalance(account.type, account.balance))}</p>
          <p className="text-xs text-muted-foreground">{account.entries} entri jurnal{account.children > 0 ? ` · ${account.children} sub-akun (saldonya tidak termasuk di sini)` : ''}</p>
        </div>
        <DetailList>
          <DetailItem label="Kode"><span className="font-mono">{account.code}</span></DetailItem>
          <DetailItem label="Tipe">{type?.label ?? account.type}</DetailItem>
          <DetailItem label="Akun induk">{parent ? `${parent.code} ${parent.name}` : '—'}</DetailItem>
          <DetailItem label="Status">{account.active ? 'Aktif' : 'Nonaktif'}</DetailItem>
          <DetailItem label="Keterangan" wide>{account.description || '—'}</DetailItem>
        </DetailList>
      </div> },
      { id: 'entries', label: 'Transaksi', content: <AccountEntriesTab account={account} /> },
    ] : undefined} />
}

function AccountEntriesTab({ account }: { account: Account }) {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const today = books?.today
  const [range, setRange] = useState<DateRange>(() => presetRange('this_month', today ?? new Date().toISOString().slice(0, 10), books?.books?.fiscal_start_month ?? 1))
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ from: range.from, to: range.to, page: String(page), size: String(PAGE_SIZE) })
  const { data, isPending, error } = useQuery<AccountEntries>({ queryKey: [`/api/ledger/accounts/${account.id}/entries?${params}`], placeholderData: (previous) => previous })
  const shown = (value: number) => format(normalBalance(account.type, value))
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <PeriodPicker value={range} onChange={(next) => { setRange(next); setPage(1) }} today={today} fiscalStartMonth={books?.books?.fiscal_start_month ?? 1} />
      {data && <span className="text-xs text-muted-foreground">{data.total} entri</span>}
    </div>
    {error ? <p className="text-sm text-destructive">{error.message}</p> : isPending && !data ? <p className="text-sm text-muted-foreground">Memuat…</p> : data && <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tanggal</TableHead>
            <TableHead>Sumber</TableHead>
            <TableHead className="text-right">Debit</TableHead>
            <TableHead className="text-right">Kredit</TableHead>
            <TableHead className="text-right">Saldo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {page === 1 && <TableRow className="text-muted-foreground">
            <TableCell colSpan={4}>Saldo awal periode</TableCell>
            <TableCell className="text-right tabular-nums">{shown(data.opening)}</TableCell>
          </TableRow>}
          {data.items.map((entry) => {
            const source = sourceLink(entry.source_type, entry.source_id)
            return <TableRow key={entry.id}>
              <TableCell className="whitespace-nowrap">{formatDate(entry.date)}</TableCell>
              <TableCell className="min-w-40">
                {source.href ? <Link className="underline-offset-2 hover:underline" to={source.href}>{source.label}</Link> : source.label}
                {entry.memo && <p className="text-xs text-muted-foreground">{entry.memo}</p>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{entry.debit ? format(entry.debit) : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{entry.credit ? format(entry.credit) : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{shown(entry.balance)}</TableCell>
            </TableRow>
          })}
          {data.items.length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Tidak ada transaksi di periode ini.</TableCell></TableRow>}
        </TableBody>
        {page === pages && <TableFooter>
          <TableRow>
            <TableCell colSpan={4}>Saldo akhir periode</TableCell>
            <TableCell className="text-right tabular-nums">{shown(data.closing)}</TableCell>
          </TableRow>
        </TableFooter>}
      </Table>
      {pages > 1 && <div className="flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">Halaman {page} dari {pages}</span>
        <Button size="icon" variant="outline" className="size-8" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
        <Button size="icon" variant="outline" className="size-8" aria-label="Halaman berikutnya" disabled={page === pages} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
      </div>}
    </>}
  </div>
}
