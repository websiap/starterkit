/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Expense } from '../contract'
import { formatPercent } from '@/features/ledger/document-format'
import { printExpense } from './bill-print'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One expense: what was paid, from where, for what, and the entries it posted. */
export function ExpenseDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Expense>({ queryKey: [`/api/expenses/${id}`], enabled: id !== null })
  const expense = data && data.id === id ? data : undefined

  async function print() {
    try { if (expense) await printExpense(queryClient, expense, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={expense?.number ?? ''} subtitle={expense ? `${expense.contact_name ?? 'Tanpa penerima'} · ${formatDate(expense.date)}` : undefined}
      actions={expense && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/expenses/${expense.id}/edit`}><Pencil />Ubah</Link></Button>
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${expense.number}`} actions={[{ label: 'Duplikat', icon: Copy, to: `/app/expenses/new?from=${expense.id}` }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={expense ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Total dibayar</p>
            <p className="text-2xl font-semibold tabular-nums">{format(expense.total)}</p>
            <p className="text-xs text-muted-foreground">dari {expense.payment_account_name}</p>
          </div>
          <DetailList>
            <DetailItem label="Penerima">{expense.contact_id !== null ? <PeekLink className="underline-offset-2 hover:underline" to={`/app/vendors?view=${expense.contact_id}`}>{expense.contact_name}</PeekLink> : '—'}</DetailItem>
            <DetailItem label="Referensi">{expense.reference || '—'}</DetailItem>
            <DetailItem label="Tanggal">{formatDate(expense.date)}</DetailItem>
            <DetailItem label="Harga">{expense.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
            <DetailItem label="Mata uang">{expense.currency_code}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow><TableHead>Untuk</TableHead><TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
            <TableBody>
              {expense.lines.map((line) => <TableRow key={line.line_no}>
                <TableCell className="min-w-40 whitespace-normal">
                  {line.description || line.account_name}
                  <p className="text-xs text-muted-foreground"><span className="font-mono">{line.account_code}</span> {line.account_name}</p>
                </TableCell>
                <TableCell className="hidden text-right sm:table-cell">{line.tax_rate > 0 ? formatPercent(line.tax_rate) : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{format(line.amount)}</TableCell>
              </TableRow>)}
            </TableBody>
            <TableFooter>
              {expense.totals.groups.length > 0 && <TotalRow label={expense.prices_include_tax ? 'Dasar pengenaan pajak (di luar pajak)' : 'Dasar pengenaan pajak'} value={format(expense.totals.netTotal)} />}
              {expense.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
              <TotalRow label="Total" value={format(expense.totals.total)} strong />
            </TableFooter>
          </Table>
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{expense.notes || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(expense.created_at, expense.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(expense.updated_at, expense.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="expense" id={expense.id} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${expense?.number ?? ''}?`}
      description="Entri jurnalnya ikut dihapus dan saldo kas atau banknya kembali. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/expenses/${expense!.id}`, 'DELETE'); toast.success(`${expense!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell className="text-right sm:hidden">{label}</TableCell>
    <TableCell colSpan={2} className="hidden text-right sm:table-cell">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
