/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Plus, Printer, Send, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { rupiah, type Receipt } from '../contract'
import { receiptMessage, waLink } from '../wa'
import { rupiahInWords } from '../words'
import { Field } from './fields'

/** Prints only the element with id `print` on A5 paper, also from a drawer (pinned at the side otherwise); shared by the receipt and the savings statement. */
export const PRINT_A5 = `@media print{@page{size:A5 portrait;margin:8mm}body *{visibility:hidden}#print,#print *{visibility:visible}#print{position:absolute;left:0;top:0;width:100%;max-width:none;border:0!important;box-shadow:none!important;padding:0!important}[role=dialog]:has(#print){position:static!important;transform:none!important;animation:none!important}}`

export const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Prints after React has drawn `before()`'s state change. */
export function printSoon() { requestAnimationFrame(() => requestAnimationFrame(() => window.print())) }

/**
 * A transaction's receipt (SPEC 6.3), for the receipt page and the drawer on Transaksi: the A5 paper with "Cetak ulang"
 * on reprints, and the actions (print, WhatsApp link to `/k/:token`, void (6.5), new transaction). `id` null loads nothing.
 */
export function useReceiptView(id: string | null) {
  const query = useQuery<Receipt>({ queryKey: [`/api/schoolpay/payments/${id}`], enabled: id !== null })
  const [voiding, setVoiding] = useState(false)
  const [reprintOf, setReprintOf] = useState<number | null>(null)
  const r = query.data
  if (!r) return { query, receipt: undefined, actions: null, body: null }
  const reprint = reprintOf === r.id
  const url = `${location.origin}/k/${r.token}`

  async function print() {
    try {
      const { printed } = await request<{ printed: number }>(`/api/schoolpay/payments/${r!.id}/printed`, 'POST', {})
      setReprintOf(printed > 0 ? r!.id : null)
      printSoon()
    } catch (error) { toast.error((error as Error).message) }
  }

  const actions = <>
    <Button onClick={() => void print()}><Printer />{r.printed > 0 ? 'Cetak ulang' : 'Cetak'}</Button>
    {r.guardianPhone && <Button variant="outline" disabled={r.voided} onClick={() => window.open(waLink(r.guardianPhone, receiptMessage(r, url)), '_blank', 'noopener')}><Send />Kirim WA</Button>}
    {r.voidable && <Button variant="outline" onClick={() => setVoiding(true)}><Undo2 />Batalkan</Button>}
    <Button variant="ghost" asChild><Link to={`/app/kasir?siswa=${r.studentId}`}><Plus />Transaksi baru</Link></Button>
  </>
  const body = <>
      <style>{PRINT_A5}</style>
      <article id="print" className="mx-auto max-w-xl space-y-4 rounded-lg border bg-white p-4 text-sm sm:p-6 text-zinc-900 shadow-sm">
        <header className="flex items-start justify-between gap-4">
          <div><h2 className="text-lg font-semibold">{r.schoolName}</h2>{r.schoolAddress && <p className="text-zinc-500">{r.schoolAddress}</p>}</div>
          <div className="text-right"><p className="font-semibold tracking-wide">KUITANSI</p><p className="text-zinc-500">{r.number}</p>{reprint && <p className="text-xs font-semibold uppercase text-zinc-500">Cetak ulang</p>}</div>
        </header>
        {r.voided && <p className="rounded-md bg-red-100 p-2 text-center font-semibold text-red-800">DIBATALKAN{r.voidReason ? `: ${r.voidReason}` : ''}</p>}
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
          <dt className="text-zinc-500">Siswa</dt><dd>{r.studentName} ({r.nis})</dd>
          <dt className="text-zinc-500">Kelas</dt><dd>{r.className ?? '–'}</dd>
          <dt className="text-zinc-500">Tanggal</dt><dd>{longDate(r.date)}</dd>
          <dt className="text-zinc-500">Cara bayar</dt><dd>{r.methodName}{r.savings ? ` (${r.savings.type === 'deposit' ? 'setor' : 'tarik'} ${r.savings.number})` : ''}</dd>
        </dl>
        <table className="w-full border-collapse">
          <thead><tr className="border-b text-left text-zinc-500"><th className="py-1 font-normal">Pembayaran</th><th className="py-1 text-right font-normal">Jumlah</th><th className="py-1 text-right font-normal">Sisa</th></tr></thead>
          <tbody>
            {r.lines.map(line => (
              <tr key={line.lineId} className="border-b border-zinc-100">
                <td className="py-1">{line.amount < 0 && <span className="text-zinc-500">Pemindahan lebih bayar · </span>}{line.typeName} {line.label}{line.yearName ? <span className="text-zinc-500"> · {line.yearName}</span> : null}</td>
                <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums">{rupiah(line.amount)}</td>
                <td className="whitespace-nowrap py-1 pl-2 text-right tabular-nums text-zinc-500">{line.remaining < 0 ? `lebih ${rupiah(-line.remaining)}` : rupiah(line.remaining)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-end justify-between gap-4">
          <div><p className="text-zinc-500">{r.total < 0 ? 'Dikembalikan' : 'Total'}</p><p className="text-xl font-bold tabular-nums">{rupiah(Math.abs(r.total))}</p><p className="text-xs italic text-zinc-500">{rupiahInWords(Math.abs(r.total))}</p></div>
          <div className="text-center text-zinc-500"><p>Petugas</p><p className="mt-10 font-medium text-zinc-900">{r.recordedBy ?? '–'}</p></div>
        </div>
        {r.note && <p className="text-zinc-500">Catatan: {r.note}</p>}
        {r.footer && <><div className="border-t border-dashed" /><p className="text-center text-xs text-zinc-500">{r.footer}</p></>}
      </article>
      {voiding && (
        <FormDialog title="Batalkan transaksi" description="Pembayaran dikembalikan ke tagihan dan catatan tabungan yang terkait ikut dibatalkan. Nomornya tidak dipakai lagi; riwayatnya tetap tersimpan." submit="Batalkan transaksi" busyLabel="Membatalkan…" destructive onClose={() => setVoiding(false)}
          onSubmit={async (data) => { await request(`/api/schoolpay/payments/${r.id}/void`, 'POST', { reason: data.get('reason') }); toast.success('Transaksi dibatalkan.'); setVoiding(false) }}>
          <Field label="Alasan" htmlFor="void-reason"><Input id="void-reason" name="reason" required maxLength={300} autoComplete="off" /></Field>
        </FormDialog>
      )}
  </>
  return { query, receipt: r, actions, body }
}

export const printedLabel = (r: Receipt) => r.printed > 0 ? `Sudah dicetak ${r.printed} kali.` : 'Belum dicetak.'

export default function ReceiptPage() {
  const { id } = useParams()
  const { query, receipt: r, actions, body } = useReceiptView(id ?? null)
  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  if (!r) return <EmptyState title="Kuitansi tidak ditemukan" description={query.error?.message} />
  return (
    <div className="space-y-6">
      <PageHeader title={`Kuitansi ${r.number}`} back={{ to: `/app/siswa/${r.studentId}`, label: r.studentName }} description={printedLabel(r)} actions={actions} />
      {body}
    </div>
  )
}
