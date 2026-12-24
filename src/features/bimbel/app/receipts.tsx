/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CircleCheck, Clock, Printer, Send } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { receiptRows, rupiah, type ReceiptDetail, type ReceiptSummary } from '../contract'
import { receiptMessage, waLink } from '../wa'
import { Field } from './fields'
import { UsedWarning } from './Packages'

// What every page that shows a receipt shares: its lines, sending it, voiding it, and the dialog after a payment.

export const receiptUrl = (id: number) => `/app/spp/kwitansi/${id}`

/** Opens WhatsApp with the receipt text and marks the receipt as sent. The window opens first: a browser blocks one that waits. */
export async function sendReceipt(receipt: ReceiptDetail) {
  window.open(waLink(receipt.parentPhone, receiptMessage(receipt, `${location.origin}/k/${receipt.token}`)), '_blank', 'noopener')
  try {
    await request(`/api/bimbel/receipts/${receipt.id}/sent`, 'POST', {})
    toast.success('Ditandai sudah dikirim.')
  } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menandai kwitansi.') }
}

export function ReceiptLines({ receipt, muted }: { receipt: ReceiptDetail; muted: string }) {
  return receiptRows(receipt).map((row, i) => (
    <li key={i} className="flex justify-between gap-4 py-2">
      <span>{row.description}{row.detail && <span className={`block text-xs ${muted}`}>{row.detail}</span>}</span>
      <span className="whitespace-nowrap tabular-nums">{rupiah(row.amount)}</span>
    </li>
  ))
}

/** Shown right after a payment: its receipt, or that the transfer waits for verification. */
export const PaidDialog = ({ payment, onClose }: { payment: ReceiptSummary; onClose: () => void }) =>
  payment.number ? <ReceivedDialog receiptId={payment.id} onClose={onClose} /> : <WaitingDialog amount={payment.amount} onClose={onClose} />

function WaitingDialog({ amount, onClose }: { amount: number; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Clock className="size-5 text-warning" />Menunggu verifikasi</DialogTitle>
          <DialogDescription>Transfer {rupiah(amount)} dicatat. Belum ada kwitansi dan tagihannya masih terbuka sampai uangnya terlihat di rekening.</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-row flex-wrap justify-end">
          <Button variant="outline" onClick={onClose}>Selesai</Button>
          <Button asChild><Link to="/app/transfer" onClick={onClose}>Buka Transfer</Link></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What the payment covered, and the ways to hand the receipt over. */
function ReceivedDialog({ receiptId, onClose }: { receiptId: number; onClose: () => void }) {
  const receipt = useQuery<ReceiptDetail>({ queryKey: [`/api/bimbel/receipts/${receiptId}`] }).data
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CircleCheck className="size-5 text-success" />Pembayaran tercatat</DialogTitle>
          <DialogDescription>{receipt ? `${receipt.studentName} · kwitansi ${receipt.number}` : 'Memuat kwitansi…'}</DialogDescription>
        </DialogHeader>
        {!receipt ? <Skeleton className="h-24 w-full" /> : (
          <ul className="divide-y rounded-md border px-3 text-sm">
            <ReceiptLines receipt={receipt} muted="text-muted-foreground" />
            <li className="flex justify-between gap-4 py-2 font-medium"><span>Diterima</span><span className="tabular-nums">{rupiah(receipt.amount)}</span></li>
          </ul>
        )}
        <DialogFooter className="flex-row flex-wrap justify-end">
          <Button variant="outline" onClick={onClose}>Selesai</Button>
          <Button asChild variant="outline"><Link to={receiptUrl(receiptId)}><Printer />Lihat dan cetak</Link></Button>
          <Button disabled={!receipt} onClick={() => void sendReceipt(receipt!)}><Send />Kirim WA</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Central admin only. */
export function VoidReceiptDialog({ receipt, onClose }: { receipt: { id: number; number: string; saved?: number }; onClose: () => void }) {
  const used = useQuery<ReceiptDetail>({ queryKey: [`/api/bimbel/receipts/${receipt.id}`] }).data?.used ?? 0
  return (
    <FormDialog title="Batalkan kwitansi" description={`${receipt.number}. Semua tagihan di kwitansi ini kembali belum dibayar, catatan kasnya dicoret, dan nomornya tidak dipakai lagi.${receipt.saved ? ' Kelebihan bayarnya diambil lagi dari saldo.' : ''} Riwayatnya tetap tersimpan.`} submit="Batalkan kwitansi" busyLabel="Membatalkan…" destructive onClose={onClose}
      onSubmit={async (data) => { await request(`/api/bimbel/receipts/${receipt.id}/void`, 'POST', { reason: data.get('reason') }); toast.success('Kwitansi dibatalkan.'); onClose() }}>
      <UsedWarning used={used} what="Paket sesi dari kwitansi ini" />
      <Field label="Alasan" htmlFor="void-reason"><Input id="void-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}
