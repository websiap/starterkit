/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Receipt } from '../contract'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { printReceipt } from './invoice-print'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One sales receipt: what was sold and where the money went, and the entries it posted. */
export function ReceiptDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Receipt>({ queryKey: [`/api/receipts/${id}`], enabled: id !== null })
  const receipt = data && data.id === id ? data : undefined

  async function print() {
    try { if (receipt) await printReceipt(queryClient, receipt, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={receipt?.number ?? ''} status={receipt && <Badge variant="secondary">Lunas</Badge>}
      subtitle={receipt ? `${receipt.contact_name ?? 'Pelanggan umum'} · ${formatDate(receipt.date)}` : undefined}
      actions={receipt && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/receipts/${receipt.id}/edit`}><Pencil />Ubah</Link></Button>
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${receipt.number}`} actions={[{ label: 'Duplikat', icon: Copy, to: `/app/receipts/new?from=${receipt.id}` }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={receipt ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Total diterima</p>
            <p className="text-2xl font-semibold tabular-nums">{format(receipt.total)}</p>
            <p className="text-xs text-muted-foreground">di {receipt.deposit_account_name}</p>
          </div>
          <DetailList>
            <DetailItem label="Pelanggan">{receipt.contact_id !== null
              ? <PeekLink className="underline-offset-2 hover:underline" to={`/app/customers?view=${receipt.contact_id}`}>{receipt.contact_name}</PeekLink> : 'Pelanggan umum'}</DetailItem>
            <DetailItem label="Referensi">{receipt.reference || '—'}</DetailItem>
            <DetailItem label="Tanggal">{formatDate(receipt.date)}</DetailItem>
            <DetailItem label="Harga">{receipt.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Uraian</TableHead><TableHead className="text-right">Jml</TableHead><TableHead className="hidden text-right sm:table-cell">Harga</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {receipt.lines.map((line) => <TableRow key={line.line_no}>
                <TableCell className="min-w-40">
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
              <TotalRow label="Subtotal" value={format(receipt.totals.subtotal)} />
              {receipt.totals.discountTotal > 0 && <TotalRow label={`Diskon${receipt.discount_kind === 'percent' ? ` (${formatPercent(receipt.discount_value)})` : ''}`} value={`−${format(receipt.totals.discountTotal)}`} />}
              {receipt.totals.groups.length > 0 && <TotalRow label="Dasar pengenaan pajak" value={format(receipt.totals.netTotal)} />}
              {receipt.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
              {receipt.totals.adjustment !== 0 && <TotalRow label="Penyesuaian" value={format(receipt.totals.adjustment)} />}
              <TotalRow label="Total" value={format(receipt.totals.total)} strong />
            </TableFooter>
          </Table>
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{receipt.notes || '—'}</span></DetailItem>
            <DetailItem label="Syarat dan ketentuan" wide><span className="whitespace-pre-line">{receipt.terms || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(receipt.created_at, receipt.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(receipt.updated_at, receipt.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="sales_receipt" id={receipt.id} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${receipt?.number ?? ''}?`}
      description="Entri jurnalnya ikut dihapus dan saldo kas atau bank berubah. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/receipts/${receipt!.id}`, 'DELETE'); toast.success(`${receipt!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell colSpan={4} className="text-right">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
