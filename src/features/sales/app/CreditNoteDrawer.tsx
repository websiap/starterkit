/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, HandCoins, ListChecks, Pencil, Printer, Trash2, X } from 'lucide-react'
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
import type { CreditNote, CreditNoteRefund } from '../contract'
import { formatPercent, formatQuantity } from '@/features/ledger/document-format'
import { ApplyCreditSheet, RefundSheet } from './CreditNoteSheets'
import { printCreditNote } from './invoice-print'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One credit note: what is left of it, where it was applied and refunded, its lines, and the entries it posted. */
export function CreditNoteDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const [removing, setRemoving] = useState<CreditNoteRefund | null>(null)
  const { data, isPending, error, refetch } = useQuery<CreditNote>({ queryKey: [`/api/credit-notes/${id}`], enabled: id !== null })
  const note = data && data.id === id ? data : undefined
  const used = note ? note.applied_total + note.refunded_total : 0

  async function print() {
    try { if (note) await printCreditNote(queryClient, note, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={note?.number ?? ''} status={note && (note.balance > 0 ? <Badge variant="secondary">Ada sisa</Badge> : <Badge variant="outline">Habis dipakai</Badge>)}
      subtitle={note ? `${note.contact_name} · ${formatDate(note.date)}` : undefined}
      actions={note && <>
        {note.balance > 0 && <Button size="sm" onClick={() => setApplying(true)}><ListChecks />Terapkan ke faktur</Button>}
        {note.balance > 0 && <Button size="sm" variant="outline" onClick={() => setRefunding(true)}><HandCoins />Kembalikan dana</Button>}
        <Button size="sm" variant="outline" asChild><Link to={`/app/credit-notes/${note.id}/edit`}><Pencil />Ubah</Link></Button>
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${note.number}`} actions={[
          { label: 'Ubah penerapan', icon: ListChecks, onSelect: () => setApplying(true), hidden: note.balance > 0 || note.applied_total === 0 },
          { label: 'Duplikat', icon: Copy, to: `/app/credit-notes/new?from=${note.id}` },
        ]} danger={[{ label: used > 0 ? 'Hapus (sudah dipakai)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(true), disabled: used > 0 }]} />
      </>}
      tabs={note ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Sisa nota kredit</p>
              <p className="text-2xl font-semibold tabular-nums">{format(note.balance)}</p>
              <p className="text-xs text-muted-foreground">dari total {format(note.total)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 text-sm">
              <dt className="text-muted-foreground">Diterapkan</dt><dd className="text-right tabular-nums">{format(note.applied_total)}</dd>
              <dt className="text-muted-foreground">Dikembalikan</dt><dd className="text-right tabular-nums">{format(note.refunded_total)}</dd>
            </dl>
          </div>
          <DetailList>
            <DetailItem label="Pelanggan"><PeekLink className="underline-offset-2 hover:underline" to={`/app/customers?view=${note.contact_id}`}>{note.contact_name}</PeekLink></DetailItem>
            <DetailItem label="Referensi">{note.reference || '—'}</DetailItem>
            <DetailItem label="Tanggal">{formatDate(note.date)}</DetailItem>
            <DetailItem label="Harga">{note.prices_include_tax ? 'Sudah termasuk pajak' : 'Belum termasuk pajak'}</DetailItem>
          </DetailList>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Uraian</TableHead><TableHead className="text-right">Jml</TableHead><TableHead className="hidden text-right sm:table-cell">Harga</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Pajak</TableHead><TableHead className="text-right">Jumlah</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {note.lines.map((line) => <TableRow key={line.line_no}>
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
              <TotalRow label="Subtotal" value={format(note.totals.subtotal)} />
              {note.totals.discountTotal > 0 && <TotalRow label={`Diskon${note.discount_kind === 'percent' ? ` (${formatPercent(note.discount_value)})` : ''}`} value={`−${format(note.totals.discountTotal)}`} />}
              {note.totals.groups.length > 0 && <TotalRow label="Dasar pengenaan pajak" value={format(note.totals.netTotal)} />}
              {note.totals.groups.map((group) => <TotalRow key={group.rate} label={`Pajak ${formatPercent(group.rate)}`} value={format(group.tax)} />)}
              {note.totals.adjustment !== 0 && <TotalRow label="Penyesuaian" value={format(note.totals.adjustment)} />}
              <TotalRow label="Total" value={format(note.totals.total)} strong />
            </TableFooter>
          </Table>
          {note.allocations.length > 0 && <Table>
            <TableHeader><TableRow><TableHead>Diterapkan ke</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
            <TableBody>
              {note.allocations.map((allocation) => <TableRow key={allocation.invoice_id ?? 'opening'}>
                <TableCell>{allocation.invoice_id === null ? 'Saldo awal' : <PeekLink className="underline-offset-2 hover:underline" to={`/app/invoices?view=${allocation.invoice_id}`}>{allocation.invoice_number}</PeekLink>}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(allocation.date)}</TableCell>
                <TableCell className="text-right tabular-nums">{format(allocation.amount)}</TableCell>
              </TableRow>)}
            </TableBody>
          </Table>}
          {note.refunds.length > 0 && <Table>
            <TableHeader><TableRow><TableHead>Pengembalian dana</TableHead><TableHead>Tanggal</TableHead><TableHead className="text-right">Jumlah</TableHead><TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {note.refunds.map((refund) => <TableRow key={refund.id}>
                <TableCell>{refund.account_name}{refund.reference && <p className="text-xs text-muted-foreground">{refund.reference}</p>}</TableCell>
                <TableCell className="whitespace-nowrap">{formatDate(refund.date)}</TableCell>
                <TableCell className="text-right tabular-nums">{format(refund.amount)}</TableCell>
                <TableCell><Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus pengembalian ${format(refund.amount)}`} onClick={() => setRemoving(refund)}><X /></Button></TableCell>
              </TableRow>)}
            </TableBody>
          </Table>}
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{note.notes || '—'}</span></DetailItem>
            <DetailItem label="Syarat dan ketentuan" wide><span className="whitespace-pre-line">{note.terms || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(note.created_at, note.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(note.updated_at, note.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="credit_note" id={note.id} /> },
      ] : undefined} />
    {note && <ApplyCreditSheet note={note} open={applying} onClose={() => setApplying(false)} />}
    {note && <RefundSheet note={note} open={refunding} onClose={() => setRefunding(false)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title="Hapus pengembalian dana?"
      description="Entri jurnalnya ikut dihapus dan jumlahnya kembali menjadi sisa nota kredit."
      onConfirm={async () => { await request(`/api/credit-notes/${note!.id}/refunds/${removing!.id}`, 'DELETE'); toast.success('Pengembalian dihapus.') }} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${note?.number ?? ''}?`}
      description="Entri jurnalnya ikut dihapus dan piutang pelanggan bertambah kembali. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/credit-notes/${note!.id}`, 'DELETE'); toast.success(`${note!.number} dihapus.`); onClose() }} />
  </>
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <TableRow className={strong ? 'font-semibold' : undefined}>
    <TableCell colSpan={4} className="text-right">{label}</TableCell>
    <TableCell className="text-right tabular-nums">{value}</TableCell>
  </TableRow>
}
