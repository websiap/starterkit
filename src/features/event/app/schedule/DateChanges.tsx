/** @jsxImportSource react */
// The buyers of a moved or cancelled date whom email does not reach: one WhatsApp message each, already written.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, MessageCircle } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import type { ChangeContact, DateChange, EventDetail } from '../../contract'
import { useEvent } from '../EventWorkspace'
import { formatRange } from '../format'
import { rupiah } from '../money'
import { copyText, orderLink, whatsappMessage } from '../orders/OrderSheet'

export function DateChanges() {
  const event = useEvent()
  const { data } = useQuery<DateChange[]>({ queryKey: [`/api/admin/acara/${event.id}/perubahan`] })
  const [open, setOpen] = useState<DateChange | null>(null)
  if (!data || data.length === 0) return null
  return <section className="rounded-xl border bg-card" aria-labelledby="changes-title">
    <header className="border-b px-5 py-3"><h2 id="changes-title" className="font-semibold">Perlu diberi tahu lewat WhatsApp</h2>
      <p className="text-sm text-muted-foreground">Pembeli ini tidak bisa dikirimi email. Daftar ini hilang sendiri setelah 30 hari.</p></header>
    <ul className="divide-y">{data.map((change) => <li key={change.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1"><p className="font-medium">{change.kind === 'moved' ? 'Jadwal berubah' : 'Tanggal dibatalkan'} · {change.contacts} pesanan</p>
        <p className="text-sm text-muted-foreground">{change.kind === 'moved' ? `Jadwal baru: ${formatRange(change.to.starts_at, change.to.ends_at, event.timezone)}` : formatRange(change.from.starts_at, change.from.ends_at, event.timezone)}</p></div>
      <Button size="sm" variant="outline" onClick={() => setOpen(change)}>Lihat daftar</Button>
    </li>)}</ul>
    <Sheet open={open !== null} onOpenChange={(o) => { if (!o) setOpen(null) }}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-lg">{open && <Contacts event={event} change={open} />}</SheetContent>
    </Sheet>
  </section>
}

function Contacts({ event, change }: { event: EventDetail; change: DateChange }) {
  const { data } = useQuery<ChangeContact[]>({ queryKey: [`/api/admin/acara/${event.id}/perubahan/${change.id}`] })
  return <>
    <SheetHeader className="border-b"><SheetTitle>{change.kind === 'moved' ? 'Jadwal berubah' : 'Tanggal dibatalkan'}</SheetTitle>
      <SheetDescription>Tekan WhatsApp untuk membuka pesan yang sudah terisi, lalu kirim.</SheetDescription></SheetHeader>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {!data ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : <ul className="divide-y">{data.map((contact) => <li key={contact.order_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1"><p className="font-medium">{contact.name}</p>
          <p className="text-sm text-muted-foreground"><span className="font-mono">{contact.code}</span> · {contact.phone ? `+${contact.phone}` : 'tanpa nomor'}</p></div>
        <Button size="sm" variant="ghost" onClick={() => void copyText(messageFor(event, change, contact), 'Pesan disalin.')}><Copy />Salin pesan</Button>
        <Button size="sm" variant="outline" asChild><a href={whatsappMessage(contact.phone, messageFor(event, change, contact))} target="_blank" rel="noreferrer"><MessageCircle />WhatsApp</a></Button>
      </li>)}</ul>}
    </div>
  </>
}

function messageFor(event: EventDetail, change: DateChange, contact: ChangeContact): string {
  const range = (start: string, end: string | null) => formatRange(start, end, event.timezone)
  const old = range(contact.from.starts_at, contact.from.ends_at)
  const lines = change.kind === 'moved'
    ? [`Halo ${contact.name}, jadwal ${event.title} berubah.`, `Jadwal lama: ${old}`, `Jadwal baru: ${range(change.to.starts_at, change.to.ends_at)}`, change.reason && `Alasan: ${change.reason}`,
      `Tiket Anda (pesanan ${contact.code}) tetap berlaku.${contact.refund_until ? ` Kalau tidak bisa hadir, buka halaman pesanan lalu pilih “Tidak bisa hadir” paling lambat ${range(contact.refund_until, null)}.` : ''}`]
    : [`Halo ${contact.name}, ${event.title} pada ${old} dibatalkan. Tiket Anda (pesanan ${contact.code}) tidak berlaku lagi.`, change.reason && `Alasan: ${change.reason}`,
      contact.refund > 0 && `Uang Anda sebesar ${rupiah(contact.refund)} akan dikembalikan. Isi rekening tujuannya di halaman pesanan.`]
  return [...lines.filter(Boolean), `Halaman pesanan: ${orderLink(contact)}`].join('\n')
}
