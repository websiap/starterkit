/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CheckCircle2, Copy, FileText, Pencil, Printer, Send, Share2, Trash2, Undo2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Estimate, EstimateStatus } from '../contract'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { EstimateStatusBadge } from './estimate-ui'
import { printEstimate } from './invoice-print'
import { ShareDialog } from './ShareDialog'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One estimate: its status and what it offers, with the actions that move it along (send, accept, reject, make an invoice, print). */
export function EstimateDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const [sharing, setSharing] = useState(false)
  const { data, isPending, error, refetch } = useQuery<Estimate>({ queryKey: [`/api/estimates/${id}`], enabled: id !== null })
  const estimate = data && data.id === id ? data : undefined
  const converted = estimate?.status === 'converted'

  async function mark(status: EstimateStatus, done: string) {
    try { await request(`/api/estimates/${id}/status`, 'POST', { status }); toast.success(done) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah status.') }
  }

  async function print() {
    try { if (estimate) await printEstimate(queryClient, estimate, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={estimate?.number ?? ''} status={estimate && <EstimateStatusBadge estimate={estimate} />}
      subtitle={estimate ? `${estimate.contact_name} · ${formatDate(estimate.date)}` : undefined}
      actions={estimate && <>
        {!converted && <Button size="sm" asChild><Link to={`/app/invoices/new?estimate=${estimate.id}`}><FileText />Jadikan faktur</Link></Button>}
        {!converted && <Button size="sm" variant="outline" asChild><Link to={`/app/estimates/${estimate.id}/edit`}><Pencil />Ubah</Link></Button>}
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <Button size="sm" variant="outline" onClick={() => setSharing(true)}><Share2 />Bagikan</Button>
        <RowActions label={`Aksi untuk ${estimate.number}`} actions={[
          { label: 'Tandai terkirim', icon: Send, onSelect: () => void mark('sent', `${estimate.number} ditandai terkirim.`), hidden: converted || estimate.status === 'sent' },
          { label: 'Tandai diterima', icon: CheckCircle2, onSelect: () => void mark('accepted', `${estimate.number} ditandai diterima.`), hidden: converted || estimate.status === 'accepted' },
          { label: 'Tandai ditolak', icon: XCircle, onSelect: () => void mark('rejected', `${estimate.number} ditandai ditolak.`), hidden: converted || estimate.status === 'rejected' },
          { label: 'Kembalikan ke draf', icon: Undo2, onSelect: () => void mark('draft', `${estimate.number} kembali menjadi draf.`), hidden: converted || estimate.status === 'draft' },
          { label: 'Duplikat', icon: Copy, to: `/app/estimates/new?from=${estimate.id}` },
        ]} danger={[{ label: converted ? 'Hapus (sudah jadi faktur)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(true), disabled: converted }]} />
      </>}>
      {estimate && <div className="space-y-6">
        <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Total penawaran</p>
            <p className="text-2xl font-semibold tabular-nums">{format(estimate.total)}</p>
            <p className="text-xs text-muted-foreground">berlaku sampai <span className={estimate.expired ? 'text-destructive' : undefined}>{formatDate(estimate.expiry_date)}</span></p>
          </div>
          {converted && estimate.converted_invoice_id !== null && <div className="text-sm">
            <p className="text-xs text-muted-foreground">Dijadikan faktur</p>
            <PeekLink className="font-medium underline-offset-2 hover:underline" to={`/app/invoices?view=${estimate.converted_invoice_id}`}>{estimate.converted_invoice_number ?? 'Lihat faktur'}</PeekLink>
            <p className="text-xs text-muted-foreground">Hapus fakturnya untuk membuka penawaran ini lagi.</p>
          </div>}
        </div>
        <DetailList>
          <DetailItem label="Pelanggan"><PeekLink className="underline-offset-2 hover:underline" to={`/app/customers?view=${estimate.contact_id}`}>{estimate.contact_name}</PeekLink></DetailItem>
          <DetailItem label="Referensi">{estimate.reference || '—'}</DetailItem>
          <DetailItem label="Tanggal">{formatDate(estimate.date)}</DetailItem>
          <DetailItem label="Dikirim">{estimate.sent_at ? stamp(estimate.sent_at, null) : '—'}</DetailItem>
          {estimate.shared && <DetailItem label="Tautan publik">{estimate.viewed_at ? `Dibuka ${stamp(estimate.viewed_at, null)}` : 'Dibagikan, belum dibuka'}</DetailItem>}
          <DetailItem label="Harga">{estimate.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
          <DetailItem label="Mata uang">{estimate.currency_code}</DetailItem>
        </DetailList>
        <Table>
          <TableHeader><TableRow>
            <TableHead>Uraian</TableHead><TableHead className="text-right">Jml</TableHead><TableHead className="hidden text-right sm:table-cell">Harga</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {estimate.lines.map((line) => <TableRow key={line.line_no}>
              <TableCell className="min-w-40">
                {line.item_name ?? line.description ?? '—'}
                {line.item_name && line.description && line.description !== line.item_name && <p className="text-xs text-muted-foreground">{line.description}</p>}
                {line.discount_rate > 0 && <p className="text-xs text-muted-foreground">diskon {formatPercent(line.discount_rate)}</p>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatQuantity(line.quantity)}</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{format(line.unit_price)}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{line.tax_rate > 0 ? formatPercent(line.tax_rate) : '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{format(line.amount)}</TableCell>
            </TableRow>)}
          </TableBody>
          <TableFooter>
            <TotalRow label="Subtotal" value={format(estimate.totals.subtotal)} />
            {estimate.totals.discountTotal > 0 && <TotalRow label={`Diskon${estimate.discount_kind === 'percent' ? ` (${formatPercent(estimate.discount_value)})` : ''}`} value={`−${format(estimate.totals.discountTotal)}`} />}
            {estimate.totals.groups.length > 0 && <TotalRow label="Dasar pengenaan pajak" value={format(estimate.totals.netTotal)} />}
            {estimate.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
            {estimate.totals.adjustment !== 0 && <TotalRow label="Penyesuaian" value={format(estimate.totals.adjustment)} />}
            <TotalRow label="Total" value={format(estimate.totals.total)} strong />
          </TableFooter>
        </Table>
        <DetailList>
          <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{estimate.notes || '—'}</span></DetailItem>
          <DetailItem label="Syarat dan ketentuan" wide><span className="whitespace-pre-line">{estimate.terms || '—'}</span></DetailItem>
          <DetailItem label="Dibuat">{stamp(estimate.created_at, estimate.created_by_name)}</DetailItem>
          <DetailItem label="Terakhir diubah">{stamp(estimate.updated_at, estimate.updated_by_name)}</DetailItem>
        </DetailList>
      </div>}
    </DetailDrawer>
    {estimate && <ShareDialog kind="estimate" id={estimate.id} number={estimate.number} contactId={estimate.contact_id} contactName={estimate.contact_name} amount={estimate.total} open={sharing} onClose={() => setSharing(false)} />}
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${estimate?.number ?? ''}?`}
      description="Penawaran ini dihapus permanen. Tidak ada jurnal yang terpengaruh."
      onConfirm={async () => { await request(`/api/estimates/${estimate!.id}`, 'DELETE'); toast.success(`${estimate!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell colSpan={4} className="text-right">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
