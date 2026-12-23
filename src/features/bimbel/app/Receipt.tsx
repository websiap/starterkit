/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Printer, Send, Undo2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { rupiah, type ReceiptDetail } from '../contract'
import { rupiahInWords } from '../words'
import { fullDate } from './labels'
import { useMe } from './me'
import { ReceiptLines, VoidReceiptDialog, sendReceipt } from './receipts'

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

  return (
    <div className="space-y-6">
      <style>{PRINT}</style>
      <PageHeader title={`Kwitansi ${r.number}`} back={{ to: '/app/spp', label: 'Tagihan' }} description={r.sentAt ? `Dikirim lewat WhatsApp ${new Date(r.sentAt).toLocaleString('id-ID')}.` : undefined}
        actions={<>
          <Button variant="outline" onClick={() => { document.body.classList.toggle('thermal', !thermal); setThermal(!thermal) }}>{thermal ? '80 mm' : 'A5'}</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer />Cetak</Button>
          <Button variant="outline" onClick={() => void sendReceipt(r)} disabled={r.voided}><Send />Kirim WA</Button>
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
          <dt className="text-zinc-500">Tanggal</dt><dd>{fullDate(r.paidOn)}</dd>
          <dt className="text-zinc-500">Cara bayar</dt><dd>{r.method === 'tunai' ? 'Tunai' : 'Transfer'}</dd>
          <dt className="text-zinc-500">Petugas</dt><dd>{r.recordedBy ?? '–'}</dd>
        </dl>
        <ul className="divide-y border-y text-sm"><ReceiptLines lines={r.lines} muted="text-zinc-500" /></ul>
        <div className="text-sm"><div className="flex justify-between gap-4 text-xl font-bold"><span>Jumlah</span><span className="whitespace-nowrap">{rupiah(r.amount)}</span></div><div className="text-xs text-zinc-500">{rupiahInWords(r.amount)}</div></div>
        {!r.voided && r.leftAfter > 0 && <p className="text-sm">Sisa tagihan setelah pembayaran ini: {rupiah(r.leftAfter)}</p>}
        <div className="border-t border-dashed" />
        <p className="text-center text-xs text-zinc-500">{r.footer}</p>
      </article>
      {voiding && <VoidReceiptDialog receipt={r} onClose={() => setVoiding(false)} />}
    </div>
  )
}
