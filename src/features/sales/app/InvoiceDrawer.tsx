/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Ban, Copy, FileMinus, HandCoins, Pencil, Printer, Share2, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Invoice, InvoiceWriteOff } from '../contract'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { printInvoice } from './invoice-print'
import { customerOwes } from '../invoice-print'
import { ShareDialog } from './ShareDialog'
import { WriteOffSheet } from './WriteOffSheet'
import { InvoiceStatusBadge } from './invoice-ui'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One invoice: what is owed and settled, its lines and totals, and the entries it posted. */
export function InvoiceDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const [writingOff, setWritingOff] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [removing, setRemoving] = useState<InvoiceWriteOff | null>(null)
  const { data, isPending, error, refetch } = useQuery<Invoice>({ queryKey: [`/api/invoices/${id}`], enabled: id !== null })
  const invoice = data && data.id === id ? data : undefined
  const draft = invoice?.status === 'draft'
  const settled = invoice ? invoice.paid_total + invoice.credited_total + invoice.written_off_total : 0

  async function print() {
    try { if (invoice) await printInvoice(queryClient, invoice, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={invoice?.number ?? ''} status={invoice && <InvoiceStatusBadge invoice={invoice} />}
      subtitle={invoice ? `${invoice.contact_name} · ${formatDate(invoice.date)}` : undefined}
      actions={invoice && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/invoices/${invoice.id}/edit`}><Pencil />Ubah</Link></Button>
        {!draft && invoice.balance > 0 && <Button size="sm" asChild><Link to={`/app/payments/new?invoice=${invoice.id}`}><HandCoins />Catat pembayaran</Link></Button>}
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        {!draft && <Button size="sm" variant="outline" onClick={() => setSharing(true)}><Share2 />Bagikan</Button>}
        <RowActions label={`Aksi untuk ${invoice.number}`} actions={[{ label: 'Duplikat', icon: Copy, to: `/app/invoices/new?from=${invoice.id}` }, { label: 'Buat nota kredit', icon: FileMinus, to: `/app/credit-notes/new?invoice=${invoice.id}`, hidden: draft }, { label: 'Hapus piutang', icon: Ban, onSelect: () => setWritingOff(true), hidden: draft || invoice.balance === 0 }]}
          danger={[{ label: settled > 0 ? 'Hapus (sudah ada pembayaran)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(true), disabled: settled > 0 }]} />
      </>}
      tabs={invoice ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          {!draft && <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Sisa tagihan</p>
              <p className="text-2xl font-semibold tabular-nums">{format(invoice.balance)}</p>
              <p className="text-xs text-muted-foreground">dari total {format(invoice.total)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 text-sm">
              <dt className="text-muted-foreground">Dibayar</dt><dd className="text-right tabular-nums">{format(invoice.paid_total)}</dd>
              <dt className="text-muted-foreground">Dikreditkan</dt><dd className="text-right tabular-nums">{format(invoice.credited_total)}</dd>
              <dt className="text-muted-foreground">Dihapus</dt><dd className="text-right tabular-nums">{format(invoice.written_off_total)}</dd>
            </dl>
          </div>}
          <DetailList>
            <DetailItem label="Pelanggan"><PeekLink className="underline-offset-2 hover:underline" to={`/app/customers?view=${invoice.contact_id}`}>{invoice.contact_name}</PeekLink></DetailItem>
            <DetailItem label="Referensi">{invoice.reference || '—'}</DetailItem>
            {invoice.estimate_id !== null && <DetailItem label="Dari penawaran"><PeekLink className="underline-offset-2 hover:underline" to={`/app/estimates?view=${invoice.estimate_id}`}>{invoice.estimate_number ?? 'Lihat penawaran'}</PeekLink></DetailItem>}
            <DetailItem label="Tanggal">{formatDate(invoice.date)}</DetailItem>
            <DetailItem label="Jatuh tempo"><span className={invoice.overdue ? 'text-destructive' : undefined}>{formatDate(invoice.due_date)}</span></DetailItem>
            <DetailItem label="Harga">{invoice.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
            <DetailItem label="Mata uang">{invoice.currency_code}</DetailItem>
            {invoice.shared && <DetailItem label="Tautan publik">{invoice.viewed_at ? `Dibuka ${stamp(invoice.viewed_at, null)}` : 'Dibagikan, belum dibuka'}</DetailItem>}
          </DetailList>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Uraian</TableHead><TableHead className="text-right">Jml</TableHead><TableHead className="hidden text-right sm:table-cell">Harga</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {invoice.lines.map((line) => <TableRow key={line.line_no}>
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
              <TotalRow label="Subtotal" value={format(invoice.totals.subtotal)} />
              {invoice.totals.discountTotal > 0 && <TotalRow label={`Diskon${invoice.discount_kind === 'percent' ? ` (${formatPercent(invoice.discount_value)})` : ''}`} value={`−${format(invoice.totals.discountTotal)}`} />}
              {invoice.totals.groups.length > 0 && <TotalRow label="Dasar pengenaan pajak" value={format(invoice.totals.netTotal)} />}
              {invoice.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
              {invoice.totals.adjustment !== 0 && <TotalRow label="Penyesuaian" value={format(invoice.totals.adjustment)} />}
              <TotalRow label="Total" value={format(invoice.totals.total)} strong />
            </TableFooter>
          </Table>
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{invoice.notes || '—'}</span></DetailItem>
            <DetailItem label="Syarat dan ketentuan" wide><span className="whitespace-pre-line">{invoice.terms || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(invoice.created_at, invoice.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(invoice.updated_at, invoice.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'payments', label: `Pembayaran${invoice.payments.length + invoice.credits.length + invoice.write_offs.length ? ` (${invoice.payments.length + invoice.credits.length + invoice.write_offs.length})` : ''}`, content: invoice.payments.length + invoice.credits.length + invoice.write_offs.length === 0
          ? <p className="py-6 text-center text-sm text-muted-foreground">{draft ? 'Faktur draf belum bisa dibayar.' : 'Belum ada pembayaran, nota kredit, atau penghapusan untuk faktur ini.'}</p>
          : <div className="space-y-6">
            {invoice.payments.length > 0 && <Table>
              <TableHeader><TableRow><TableHead>Pembayaran</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
              <TableBody>
                {invoice.payments.map((payment) => <TableRow key={payment.payment_id}>
                  <TableCell><PeekLink className="underline-offset-2 hover:underline" to={`/app/payments?view=${payment.payment_id}`}>{payment.number}</PeekLink></TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(payment.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(payment.amount)}</TableCell>
                </TableRow>)}
              </TableBody>
            </Table>}
            {invoice.credits.length > 0 && <Table>
              <TableHeader><TableRow><TableHead>Nota kredit</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
              <TableBody>
                {invoice.credits.map((credit) => <TableRow key={credit.credit_note_id}>
                  <TableCell><PeekLink className="underline-offset-2 hover:underline" to={`/app/credit-notes?view=${credit.credit_note_id}`}>{credit.number}</PeekLink></TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(credit.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(credit.amount)}</TableCell>
                </TableRow>)}
              </TableBody>
            </Table>}
            {invoice.write_offs.length > 0 && <Table>
              <TableHeader><TableRow><TableHead>Piutang dihapus</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead><TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
              <TableBody>
                {invoice.write_offs.map((writeOff) => <TableRow key={writeOff.id}>
                  <TableCell>{writeOff.account_name}{writeOff.memo && <p className="text-xs text-muted-foreground">{writeOff.memo}</p>}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(writeOff.date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format(writeOff.amount)}</TableCell>
                  <TableCell><Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Batalkan penghapusan ${format(writeOff.amount)}`} onClick={() => setRemoving(writeOff)}><X /></Button></TableCell>
                </TableRow>)}
              </TableBody>
            </Table>}
          </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="invoice" id={invoice.id} draft={draft} /> },
      ] : undefined} />
    {invoice && !draft && <ShareDialog kind="invoice" id={invoice.id} number={invoice.number} contactId={invoice.contact_id} contactName={invoice.contact_name} amount={customerOwes(invoice)} open={sharing} onClose={() => setSharing(false)} />}
    {invoice && <WriteOffSheet invoice={invoice} open={writingOff} onClose={() => setWritingOff(false)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Batalkan penghapusan" title="Batalkan penghapusan piutang?"
      description="Entri jurnalnya ikut dihapus dan jumlahnya kembali menjadi sisa tagihan faktur."
      onConfirm={async () => { await request(`/api/invoices/${invoice!.id}/write-offs/${removing!.id}`, 'DELETE'); toast.success('Penghapusan dibatalkan.') }} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${invoice?.number ?? ''}?`}
      description={draft ? 'Draf ini dihapus permanen.' : 'Entri jurnalnya ikut dihapus dan piutang pelanggan berkurang. Tindakan ini tidak bisa dibatalkan.'}
      onConfirm={async () => { await request(`/api/invoices/${invoice!.id}`, 'DELETE'); toast.success(`${invoice!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell colSpan={4} className="text-right">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
