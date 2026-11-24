/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Printer, Send, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { MONTH_NAMES, rupiah, type ReceiptDetail } from '../contract'
import { receiptMessage, waLink } from '../wa'
import { rupiahInWords } from '../words'
import { Field } from './fields'
import { useMe } from './me'

const PRINT = `@media print{@page{size:A5 portrait;margin:8mm}body *{visibility:hidden}#receipt,#receipt *{visibility:visible}#receipt{position:absolute;left:0;top:0;width:100%;border:0!important;box-shadow:none!important}
body.thermal #receipt{width:72mm}body.thermal{}}`

/** The printable receipt: A5 by default, 80 mm thermal paper with the toggle. Also the place to send it by WhatsApp or void it. */
export default function Receipt() {
  const { id } = useParams()
  const { me } = useMe()
  const query = useQuery<ReceiptDetail>({ queryKey: [`/api/bimbel/receipts/${id}`] })
  const [voiding, setVoiding] = useState(false)
  const [thermal, setThermal] = useState(false)
  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  const r = query.data
  if (!r) return <EmptyState title="Kwitansi tidak ditemukan" description={query.error?.message} />
  const url = `${location.origin}/k/${r.token}`

  async function send() {
    window.open(waLink(r!.parentPhone, receiptMessage(r!, url)), '_blank', 'noopener')
    await request(`/api/bimbel/receipts/${r!.id}/sent`, 'POST', {})
    toast.success('Ditandai sudah dikirim.')
  }

  return (
    <div className="space-y-6">
      <style>{PRINT}</style>
      <PageHeader title={`Kwitansi ${r.number}`} back={{ to: '/app/spp', label: 'SPP' }} description={r.sentAt ? `Dikirim lewat WhatsApp ${new Date(r.sentAt).toLocaleString('id-ID')}.` : undefined}
        actions={<>
          <Button variant="outline" onClick={() => { document.body.classList.toggle('thermal', !thermal); setThermal(!thermal) }}>{thermal ? '80 mm' : 'A5'}</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer />Cetak</Button>
          <Button variant="outline" onClick={() => void send()} disabled={r.voided}><Send />Kirim WA</Button>
          {me?.role === 'pusat' && !r.voided && <Button variant="outline" onClick={() => setVoiding(true)}><Undo2 />Batalkan</Button>}
        </>} />
      <article id="receipt" className="mx-auto max-w-lg space-y-4 rounded-lg border bg-white p-6 text-zinc-900 shadow-sm">
        <header className="text-center"><h2 className="text-lg font-semibold">{r.businessName}</h2><p className="text-sm text-zinc-500">{r.branchName}</p></header>
        <div className="border-t border-dashed" />
        <p className="text-center text-sm font-medium">KWITANSI {r.number}</p>
        {r.voided && <p className="rounded-md bg-red-100 p-2 text-center text-sm font-semibold text-red-800">Kwitansi ini telah dibatalkan.{r.voidReason ? ` (${r.voidReason})` : ''}</p>}
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-zinc-500">Diterima dari</dt><dd>{r.payerName}</dd>
          <dt className="text-zinc-500">Siswa</dt><dd>{r.studentName}</dd>
          <dt className="text-zinc-500">Untuk</dt><dd>SPP {MONTH_NAMES[r.month]} {r.year}{r.installment ? ` (cicilan ke-${r.installment})` : ''}</dd>
          <dt className="text-zinc-500">Tanggal</dt><dd>{new Date(`${r.paidOn}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</dd>
          <dt className="text-zinc-500">Cara bayar</dt><dd>{r.method === 'tunai' ? 'Tunai' : 'Transfer'}</dd>
          <dt className="text-zinc-500">Jumlah</dt><dd><div className="text-xl font-bold">{rupiah(r.amount)}</div><div className="text-xs text-zinc-500">{rupiahInWords(r.amount)}</div></dd>
          {r.installment !== null && <><dt className="text-zinc-500">Tagihan</dt><dd>{rupiah(r.billAmount)}</dd><dt className="text-zinc-500">Terbayar</dt><dd>{rupiah(r.paidUntil)}</dd><dt className="text-zinc-500">Sisa</dt><dd>{rupiah(r.leftAfter)}</dd></>}
          <dt className="text-zinc-500">Petugas</dt><dd>{r.recordedBy ?? '–'}</dd>
        </dl>
        <div className="border-t border-dashed" />
        <p className="text-center text-xs text-zinc-500">{r.footer}</p>
      </article>
      {voiding && (
        <FormDialog title="Batalkan kwitansi" description="Nominal ini diambil dari tagihan, catatan kasnya dicoret, dan nomornya tidak dipakai lagi. Riwayatnya tetap tersimpan." submit="Batalkan kwitansi" busyLabel="Membatalkan…" destructive onClose={() => setVoiding(false)}
          onSubmit={async (data) => { await request(`/api/bimbel/receipts/${r.id}/void`, 'POST', { reason: data.get('reason') }); toast.success('Kwitansi dibatalkan.'); setVoiding(false) }}>
          <Field label="Alasan" htmlFor="void-reason"><Input id="void-reason" name="reason" required maxLength={300} /></Field>
        </FormDialog>
      )}
    </div>
  )
}
