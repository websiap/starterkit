/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, FileMinus, HandCoins, Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Bill } from '../contract'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { printBill } from './bill-print'
import { BillStatusBadge } from './bill-ui'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One bill: what is owed and settled, its lines and totals, and the entries it posted. */
export function BillDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Bill>({ queryKey: [`/api/bills/${id}`], enabled: id !== null })
  const bill = data && data.id === id ? data : undefined
  const draft = bill?.status === 'draft'
  const settled = bill ? bill.paid_total + bill.credited_total : 0

  async function print() {
    try { if (bill) await printBill(queryClient, bill, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={bill?.number ?? ''} status={bill && <BillStatusBadge bill={bill} />}
      subtitle={bill ? `${bill.contact_name} · ${formatDate(bill.date)}` : undefined}
      actions={bill && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/bills/${bill.id}/edit`}><Pencil />Ubah</Link></Button>
        {!draft && bill.balance > 0 && <Button size="sm" asChild><Link to={`/app/payments-made/new?bill=${bill.id}`}><HandCoins />Catat pembayaran</Link></Button>}
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${bill.number}`} actions={[{ label: 'Duplikat', icon: Copy, to: `/app/bills/new?from=${bill.id}` }, { label: 'Buat nota kredit pemasok', icon: FileMinus, to: `/app/vendor-credits/new?bill=${bill.id}`, hidden: draft }]}
          danger={[{ label: settled > 0 ? 'Hapus (sudah ada pembayaran)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(true), disabled: settled > 0 }]} />
      </>}
      tabs={bill ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          {!draft && <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Sisa tagihan</p>
              <p className="text-2xl font-semibold tabular-nums">{format(bill.balance)}</p>
              <p className="text-xs text-muted-foreground">dari total {format(bill.total)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 text-sm">
              <dt className="text-muted-foreground">Dibayar</dt><dd className="text-right tabular-nums">{format(bill.paid_total)}</dd>
              <dt className="text-muted-foreground">Dikreditkan</dt><dd className="text-right tabular-nums">{format(bill.credited_total)}</dd>
            </dl>
          </div>}
          <DetailList>
            <DetailItem label="Pemasok"><PeekLink className="underline-offset-2 hover:underline" to={`/app/vendors?view=${bill.contact_id}`}>{bill.contact_name}</PeekLink></DetailItem>
            <DetailItem label="No. faktur pemasok">{bill.vendor_reference || '—'}</DetailItem>
            <DetailItem label="Tanggal">{formatDate(bill.date)}</DetailItem>
            <DetailItem label="Jatuh tempo"><span className={bill.overdue ? 'text-destructive' : undefined}>{formatDate(bill.due_date)}</span></DetailItem>
            <DetailItem label="Harga">{bill.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
            <DetailItem label="Mata uang">{bill.currency_code}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Uraian</TableHead><TableHead className="text-right">Jml</TableHead><TableHead className="hidden text-right sm:table-cell">Harga</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {bill.lines.map((line) => <TableRow key={line.line_no}>
                <TableCell className="min-w-40 whitespace-normal">
                  {line.item_name ?? line.description ?? '—'}
                  {line.item_name && line.description && line.description !== line.item_name && <p className="text-xs text-muted-foreground">{line.description}</p>}
                  <p className="text-xs text-muted-foreground"><span className="font-mono">{line.account_code}</span> {line.account_name}{line.discount_rate > 0 && ` · diskon ${formatPercent(line.discount_rate)}`}</p>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatQuantity(line.quantity)}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">{format(line.unit_price)}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{line.tax_rate > 0 ? formatPercent(line.tax_rate) : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{format(line.amount)}</TableCell>
              </TableRow>)}
            </TableBody>
            <TableFooter>
              <TotalRow label="Subtotal" value={format(bill.totals.subtotal)} />
              {bill.totals.discountTotal > 0 && <TotalRow label={`Diskon${bill.discount_kind === 'percent' ? ` (${formatPercent(bill.discount_value)})` : ''}`} value={`−${format(bill.totals.discountTotal)}`} />}
              {bill.totals.groups.length > 0 && <TotalRow label="Dasar pengenaan pajak" value={format(bill.totals.netTotal)} />}
              {bill.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
              {bill.totals.adjustment !== 0 && <TotalRow label="Penyesuaian" value={format(bill.totals.adjustment)} />}
              <TotalRow label="Total" value={format(bill.totals.total)} strong />
            </TableFooter>
          </Table>
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{bill.notes || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(bill.created_at, bill.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(bill.updated_at, bill.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'payments', label: `Pembayaran${bill.payments.length + bill.credits.length ? ` (${bill.payments.length + bill.credits.length})` : ''}`, content: bill.payments.length + bill.credits.length === 0
          ? <p className="py-6 text-center text-sm text-muted-foreground">{draft ? 'Tagihan draf belum bisa dibayar.' : 'Belum ada pembayaran atau nota kredit pemasok untuk tagihan ini.'}</p>
          : <div className="space-y-6">
            {bill.payments.length > 0 && <Table>
              <TableHeader><TableRow><TableHead>Pembayaran</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
              <TableBody>
                {bill.payments.map((payment) => <TableRow key={payment.payment_id}>
                  <TableCell><PeekLink className="underline-offset-2 hover:underline" to={`/app/payments-made?view=${payment.payment_id}`}>{payment.number}</PeekLink></TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(payment.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(payment.amount)}</TableCell>
                </TableRow>)}
              </TableBody>
            </Table>}
            {bill.credits.length > 0 && <Table>
              <TableHeader><TableRow><TableHead>Nota kredit pemasok</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
              <TableBody>
                {bill.credits.map((credit) => <TableRow key={credit.vendor_credit_id}>
                  <TableCell><PeekLink className="underline-offset-2 hover:underline" to={`/app/vendor-credits?view=${credit.vendor_credit_id}`}>{credit.number}</PeekLink></TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(credit.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(credit.amount)}</TableCell>
                </TableRow>)}
              </TableBody>
            </Table>}
          </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="bill" id={bill.id} draft={draft} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${bill?.number ?? ''}?`}
      description={draft ? 'Draf ini dihapus permanen.' : 'Entri jurnalnya ikut dihapus dan utang kepada pemasok berkurang. Tindakan ini tidak bisa dibatalkan.'}
      onConfirm={async () => { await request(`/api/bills/${bill!.id}`, 'DELETE'); toast.success(`${bill!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell colSpan={4} className="text-right">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
