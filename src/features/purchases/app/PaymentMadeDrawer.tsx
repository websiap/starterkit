/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pencil, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { SourceEntries } from '@/features/ledger/app/SourceEntries'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import { printPaymentMade } from './bill-print'
import type { PaymentMade } from '../contract'
import { PeekLink, useStacked } from '@/features/ledger/app/peek'

const stamp = (at: string, by: string | null) => `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}${by ? ` oleh ${by}` : ''}`

/** One payment: what was received, where it went (bills, the opening balance, credit), and the entries it posted. */
export function PaymentMadeDrawer({ id, onClose, onPrevious, onNext }: { id: number | null; onClose: () => void; onPrevious?: () => void; onNext?: () => void }) {
  const stacked = useStacked()
  const { format } = useMoney()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const { data, isPending, error, refetch } = useQuery<PaymentMade>({ queryKey: [`/api/payments-made/${id}`], enabled: id !== null })
  const payment = data && data.id === id ? data : undefined
  const allocated = payment ? payment.amount - payment.unapplied : 0

  async function print() {
    try { if (payment) await printPaymentMade(queryClient, payment, { money: format, date: formatDate }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
  }

  return <>
    <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide={!stacked}
      loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
      title={payment?.number ?? ''} subtitle={payment ? `${payment.contact_name} · ${formatDate(payment.date)}` : undefined}
      actions={payment && <>
        <Button size="sm" variant="outline" asChild><Link to={`/app/payments-made/${payment.id}/edit`}><Pencil />Ubah</Link></Button>
        <Button size="sm" variant="outline" onClick={() => void print()}><Printer />Cetak</Button>
        <RowActions label={`Aksi untuk ${payment.number}`} actions={[]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDeleting(true) }]} />
      </>}
      tabs={payment ? [
        { id: 'detail', label: 'Detail', content: <div className="space-y-6">
          <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Jumlah dibayar</p>
              <p className="text-2xl font-semibold tabular-nums">{format(payment.amount)}</p>
              <p className="text-xs text-muted-foreground">dari {payment.payment_account_name}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 text-sm">
              <dt className="text-muted-foreground">Dialokasikan</dt><dd className="text-right tabular-nums">{format(allocated)}</dd>
              <dt className={payment.unapplied > 0 ? 'font-medium' : 'text-muted-foreground'}>Kredit pemasok</dt><dd className={`text-right tabular-nums ${payment.unapplied > 0 ? 'font-medium' : ''}`}>{format(payment.unapplied)}</dd>
              {payment.fee > 0 && <>
                <dt className="text-muted-foreground" title={payment.fee_account_name ?? undefined}>Biaya bank</dt><dd className="text-right tabular-nums">{format(payment.fee)}</dd>
                <dt className="text-muted-foreground">Keluar dari rekening</dt><dd className="text-right tabular-nums">{format(payment.amount + payment.fee)}</dd>
              </>}
            </dl>
          </div>
          <DetailList>
            <DetailItem label="Pemasok"><PeekLink className="underline-offset-2 hover:underline" to={`/app/vendors?view=${payment.contact_id}`}>{payment.contact_name}</PeekLink></DetailItem>
            <DetailItem label="Referensi">{payment.reference || '—'}</DetailItem>
            <DetailItem label="Tanggal">{formatDate(payment.date)}</DetailItem>
            <DetailItem label="Mata uang">{payment.currency_code}</DetailItem>
            {payment.fee > 0 && <DetailItem label="Akun biaya bank">{payment.fee_account_name}</DetailItem>}
          </DetailList>
          {payment.allocations.length > 0 ? <Table>
            <TableHeader><TableRow><TableHead>Dibayarkan untuk</TableHead><TableHead className="text-right">Jumlah</TableHead></TableRow></TableHeader>
            <TableBody>
              {payment.allocations.map((allocation) => <TableRow key={allocation.bill_id ?? 'opening'}>
                <TableCell>{allocation.bill_id === null ? 'Saldo awal' : <PeekLink className="underline-offset-2 hover:underline" to={`/app/bills?view=${allocation.bill_id}`}>{allocation.bill_number}</PeekLink>}</TableCell>
                <TableCell className="text-right tabular-nums">{format(allocation.amount)}</TableCell>
              </TableRow>)}
            </TableBody>
            <TableFooter><TableRow><TableCell>Dialokasikan</TableCell><TableCell className="text-right tabular-nums">{format(allocated)}</TableCell></TableRow></TableFooter>
          </Table> : <p className="text-sm text-muted-foreground">Belum dialokasikan ke tagihan. Seluruhnya jadi kredit pemasok; ubah pembayaran ini untuk menerapkannya.</p>}
          <DetailList>
            <DetailItem label="Catatan" wide><span className="whitespace-pre-line">{payment.notes || '—'}</span></DetailItem>
            <DetailItem label="Dibuat">{stamp(payment.created_at, payment.created_by_name)}</DetailItem>
            <DetailItem label="Terakhir diubah">{stamp(payment.updated_at, payment.updated_by_name)}</DetailItem>
          </DetailList>
        </div> },
        { id: 'entries', label: 'Jurnal', content: <SourceEntries type="payment_made" id={payment.id} /> },
      ] : undefined} />
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus" title={`Hapus ${payment?.number ?? ''}?`}
      description="Entri jurnalnya ikut dihapus, dan tagihan yang dibayar dengannya kembali belum dibayar sebesar alokasinya. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/payments-made/${payment!.id}`, 'DELETE'); toast.success(`${payment!.number} dihapus.`); onClose() }} />
  </>
}
