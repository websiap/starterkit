/** @jsxImportSource react */
// What a buyer sees when their date moved or was cancelled, "Tidak bisa hadir", and where their refund should go.
import { useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { CalendarClock } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { PublicOrder, RefundTarget } from '../contract'
import { formatRange, rupiah } from '../format'
import { api, orderApi } from './api'

type OrderKey = { code: string; token: string }

/** "Jadwal berubah", with the old and the new schedule. `children`: what the buyer can do about it. */
export function MovedNotice({ order, children }: { order: PublicOrder; children?: ReactNode }) {
  if (!order.moved) return null
  const range = (date: { starts_at: string; ends_at: string }) => formatRange(date.starts_at, date.ends_at, order.event.timezone)
  return <section className="space-y-3 rounded-xl border border-warning/40 bg-warning/10 p-5 print:hidden" aria-labelledby="moved-title">
    <div className="flex items-start gap-3"><CalendarClock className="mt-0.5 size-5 shrink-0" /><div className="min-w-0 space-y-2">
      <h2 id="moved-title" className="font-semibold">Jadwal berubah</h2>
      <dl className="space-y-1 text-sm">
        <div><dt className="inline text-muted-foreground">Jadwal lama: </dt><dd className="inline line-through">{range(order.moved)}</dd></div>
        <div><dt className="inline text-muted-foreground">Jadwal baru: </dt><dd className="inline font-semibold">{range(order.date)}</dd></div>
        {order.moved.reason && <div className="wrap-anywhere"><dt className="inline text-muted-foreground">Alasan: </dt><dd className="inline whitespace-pre-line">{order.moved.reason}</dd></div>}
      </dl>
    </div></div>
    {children}
  </section>
}

/** The notice on the order page: a buyer who can come does nothing; the others may end the order until the deadline. */
export function MovedOrder({ order, code, token, onDone }: { order: PublicOrder; onDone: () => void } & OrderKey) {
  const [asking, setAsking] = useState(false)
  const { decline } = order
  return <MovedNotice order={order}>
    <div className="space-y-3 text-sm">
      <p>Bisa hadir? Anda tidak perlu melakukan apa-apa. Tiket dan kode QR Anda tetap berlaku.</p>
      {decline?.state === 'open' && <>
        <p>Tidak bisa hadir? Beri tahu paling lambat {formatRange(decline.until, null, order.event.timezone)}.{decline.refund > 0 ? ` Uang Anda sebesar ${rupiah(decline.refund)} akan dikembalikan.` : ''}</p>
        <Button variant="outline" onClick={() => setAsking(true)}>Tidak bisa hadir</Button>
      </>}
      {decline?.state === 'passed' && <p>Batas waktu untuk membatalkan sudah lewat ({formatRange(decline.until, null, order.event.timezone)}). Tidak bisa hadir? Hubungi penyelenggara.</p>}
      {decline?.state === 'checked_in' && <p>Tiket pesanan ini sudah dipakai masuk. Ada masalah? Hubungi penyelenggara.</p>}
    </div>
    {asking && decline && <DeclineDialog order={order} refund={decline.refund} code={code} token={token} onClose={() => setAsking(false)} onDone={onDone} />}
  </MovedNotice>
}

const EMPTY: RefundTarget = { bank: '', number: '', holder: '' }

function DeclineDialog({ order, refund, code, token, onClose, onDone }: { order: PublicOrder; refund: number; onClose: () => void; onDone: () => void } & OrderKey) {
  const [target, setTarget] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tickets = order.attendees.filter((attendee) => attendee.status === 'active').length
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await api(orderApi(code, token, '/tidak-hadir'), 'POST', { target: refund > 0 ? target : null })
      toast.success('Pesanan Anda dibatalkan.'); onClose(); onDone()
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto"><form onSubmit={submit} className="space-y-4">
      <DialogHeader><DialogTitle>Tidak bisa hadir?</DialogTitle>
        <DialogDescription>{tickets > 1 ? `Semua ${tickets} tiket` : 'Tiket'} di pesanan ini tidak berlaku lagi dan bisa dibeli orang lain. Pilihan ini tidak bisa diubah lagi.</DialogDescription></DialogHeader>
      {refund > 0 && <div className="space-y-3"><p className="text-sm">Penyelenggara akan mengirim {rupiah(refund)} ke rekening atau e-wallet ini. Periksa lagi, karena tidak bisa Anda ubah nanti.</p><TargetFields value={target} onChange={setTarget} /></div>}
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Kembali</Button><Button type="submit" variant="destructive" disabled={busy}>Ya, batalkan pesanan</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>
}

function TargetFields({ value, onChange }: { value: RefundTarget; onChange: (value: RefundTarget) => void }) {
  const field = (key: keyof RefundTarget, label: string, props: ComponentProps<typeof Input>) => <div className="space-y-2">
    <Label htmlFor={`refund-${key}`}>{label}</Label><Input id={`refund-${key}`} required className="bg-background" value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} {...props} /></div>
  return <div className="space-y-3">
    {field('bank', 'Bank atau e-wallet', { maxLength: 60, placeholder: 'Mis. BCA, BRI, DANA, GoPay' })}
    {field('number', 'Nomor rekening atau e-wallet', { inputMode: 'numeric', maxLength: 40, autoComplete: 'off' })}
    {field('holder', 'Atas nama', { maxLength: 100, autoComplete: 'name' })}
  </div>
}

/** An order whose money goes back: why, how much, and where to. */
export function RefundBox({ order, code, token, onDone }: { order: PublicOrder; onDone: () => void } & OrderKey) {
  const [target, setTarget] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const due = order.refund_due
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api(orderApi(code, token, '/tujuan-refund'), 'PUT', target); toast.success('Rekening tujuan tersimpan.'); onDone() }
    catch (failure) { toast.error((failure as Error).message) }
    finally { setBusy(false) }
  }
  const [title, text] = order.closed_by === 'date' ? ['Acara dibatalkan', `${order.event.title} di jadwal ini dibatalkan oleh penyelenggara. Tiket Anda tidak berlaku lagi.`]
    : order.closed_by === 'buyer' ? ['Pesanan dibatalkan', 'Anda memilih tidak bisa hadir di jadwal baru. Tiket Anda tidak berlaku lagi.']
      : ['Pembayaran diterima, tetapi tiket tidak tersedia', 'Pembayaran Anda masuk setelah waktu pemesanan habis atau pesanan dibatalkan.']
  return <section className="space-y-3 rounded-xl border border-warning/40 bg-warning/10 p-5 text-sm">
    <div className="space-y-1"><h2 className="text-base font-semibold">{title}</h2><p>{text}</p>{order.closed_reason && <p className="whitespace-pre-line wrap-anywhere">Alasan: {order.closed_reason}</p>}</div>
    {due && <p>Penyelenggara akan mengembalikan <strong>{rupiah(due.amount)}</strong>. Sebutkan kode pesanan {order.code} kalau Anda menghubunginya.</p>}
    {due?.target_saved && <p className="font-medium">Rekening tujuan sudah Anda isi. Kalau ada yang salah, segera hubungi penyelenggara.</p>}
    {due && !due.target_saved && <form onSubmit={submit} className="space-y-3 border-t border-warning/40 pt-3">
      <p className="font-medium">Ke mana uangnya dikirim?</p>
      <TargetFields value={target} onChange={setTarget} />
      <p className="text-muted-foreground">Periksa lagi sebelum menyimpan, karena tidak bisa Anda ubah nanti.</p>
      <Button type="submit" disabled={busy}>Simpan rekening tujuan</Button>
    </form>}
  </section>
}

/** Title and text for an order that is over without a refund. */
export function endedText(order: PublicOrder): { title: string; text: string } {
  const money = order.refunded > 0 ? ` Uang Anda sebesar ${rupiah(order.refunded)} sudah dikembalikan.` : order.total > 0 ? ' Kalau Anda sudah membayar, hubungi penyelenggara.' : ''
  if (order.closed_by === 'date') return { title: 'Acara dibatalkan', text: `Penyelenggara membatalkan ${order.event.title} pada ${formatRange(order.date.starts_at, order.date.ends_at, order.event.timezone)}.${money}${order.closed_reason ? ` Alasan: ${order.closed_reason}` : ''}` }
  if (order.closed_by === 'buyer') return { title: 'Pesanan dibatalkan', text: `Anda memilih tidak bisa hadir di jadwal baru. Tiketnya sudah dilepas.${money}` }
  return { title: order.status === 'expired' ? 'Waktu pemesanan habis' : 'Pesanan dibatalkan', text: 'Tiket pesanan ini sudah dilepas. Anda bisa memesan lagi dari halaman acara.' }
}
