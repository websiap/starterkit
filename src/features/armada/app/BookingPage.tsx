/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { Ban, Check, ChevronLeft, Flag, Pencil, RotateCcw, Undo2, X } from 'lucide-react'
import { purposeLabel, type BookingDetail, type LogAction } from '@/features/armada/contract'
import { durationText } from '@/features/armada/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { DetailItem, DetailList } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { AreaLink } from './AreaLink'
import { BookingStatus } from './BookingStatus'
import { ChangeSheet } from './ChangeSheet'
import { listOf, type BookingList } from './lists'
import { approveAsk, NoteDialog, rejectAsk, type Ask } from './NoteDialog'
import { useOffice } from './office'

const LOG: Record<LogAction, string> = {
  created: 'Pesanan dibuat', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan', reopened: 'Dibuka lagi',
  changed: 'Diubah', finished: 'Diselesaikan', ended: 'Selesai otomatis', expired: 'Kedaluwarsa',
}

export default function BookingPage() {
  const { id } = useParams(), { pathname } = useLocation()
  const url = `/api/armada/bookings/${id}`
  const { data: booking, error } = useQuery<BookingDetail>({ queryKey: [url] })
  const back = listOf(pathname, booking?.own ?? true)
  if (error) return <div className="space-y-6"><PageHeader back={back} title="Pesanan" /><Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert></div>
  if (!booking) return <div className="space-y-6"><PageHeader back={back} title={<Skeleton className="h-8 w-48" />} /><Skeleton className="h-64 w-full" /></div>
  // An admin on somebody else's booking, from a notification say.
  if (!pathname.startsWith(`${back.to}/`)) return <Navigate to={`${back.to}/${booking.id}`} replace />
  return <Detail booking={booking} url={url} back={back} />
}

function Detail({ booking, url, back }: { booking: BookingDetail; url: string; back: BookingList }) {
  const office = useOffice()
  const [ask, setAsk] = useState<Ask | null>(null)
  const [changing, setChanging] = useState(false)
  const can = (action: BookingDetail['actions'][number]) => booking.actions.includes(action)
  const early = booking.held_until < booking.ends_at
  const who = booking.booker.name
  const waiting = booking.shown === 'pending' || booking.shown === 'approved'

  return <div className="space-y-6">
    <div className="space-y-2">
      <AreaLink to={back.to} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />{back.label}</AreaLink>
      <PageHeader title={booking.car.name} description={booking.car.plate} actions={<>
        {can('approve') && <Button onClick={() => setAsk(approveAsk(booking.id, who))}><Check />Setujui</Button>}
        {can('reject') && <Button variant="outline" onClick={() => setAsk(rejectAsk(booking.id, who))}><X />Tolak</Button>}
        {can('finish') && <Button onClick={() => setAsk({ title: 'Selesaikan pesanan ini sekarang?', description: 'Mobil langsung bisa dipesan orang lain untuk sisa waktunya.', confirm: 'Selesaikan', path: `${url}/finish`, done: 'Pesanan selesai.' })}><Flag />Selesaikan</Button>}
        {can('change') && <Button variant="outline" onClick={() => setChanging(true)}><Pencil />Ubah</Button>}
        {can('reopen') && <Button variant="outline" onClick={() => setAsk({ title: 'Buka lagi pesanan ini?', description: 'Pesanan kembali menunggu persetujuan dan memegang mobilnya, jika mobil masih kosong.', confirm: 'Buka lagi', path: `/api/admin/armada/bookings/${booking.id}/reopen`, done: 'Pesanan dibuka lagi.', note: 'optional' })}><Undo2 />Buka lagi</Button>}
        {can('again') && <Button asChild variant="outline"><AreaLink to={`/app/pesan?ulang=${booking.id}`}><RotateCcw />Pesan Ulang</AreaLink></Button>}
        {can('cancel') && <Button variant="outline" onClick={() => setAsk({
          title: booking.own ? 'Batalkan pesanan ini?' : `Batalkan pesanan ${who}?`, confirm: 'Batalkan pesanan', path: `${url}/cancel`, done: 'Pesanan dibatalkan.', destructive: true,
          ...(booking.own ? { description: 'Mobil langsung bisa dipesan orang lain pada waktu itu.' } : { description: 'Pemesan akan melihat alasannya. Mobil langsung bisa dipesan orang lain.', note: 'required' }),
        })}><Ban />Batalkan</Button>}
      </>} />
    </div>
    <BookingStatus booking={booking} />
    {waiting && !booking.car.available && <Alert role="note"><AlertDescription>Mobil sedang tidak tersedia.</AlertDescription></Alert>}
    <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
      <Card>
        <CardHeader><CardTitle>Rincian</CardTitle></CardHeader>
        <CardContent><DetailList>
          <DetailItem label="Waktu" wide>{office.range(booking.starts_at, booking.ends_at)} {office.short} <span className="text-muted-foreground">({durationText(Date.parse(booking.ends_at) - Date.parse(booking.starts_at))})</span></DetailItem>
          {early && <DetailItem label="Selesai" wide>{office.ended(booking.held_until, booking.ends_at)}</DetailItem>}
          <DetailItem label="Pemesan">{booking.booker.name}</DetailItem>
          <DetailItem label="Keperluan">{purposeLabel(booking.purpose)}</DetailItem>
          <DetailItem label="Tujuan" wide><span className="whitespace-pre-line">{booking.destination}</span></DetailItem>
          <DetailItem label="Perkiraan jarak">{booking.distance_km === null ? '—' : `${booking.distance_km.toLocaleString('id-ID')} km`}</DetailItem>
        </DetailList></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Riwayat</CardTitle></CardHeader>
        <CardContent><ol className="space-y-4">{booking.history.map((line, index) => <li key={index} className="border-l-2 pl-3 text-sm">
          <p className="font-medium">{LOG[line.action]}</p>
          <p className="text-muted-foreground">{line.actor ?? 'Sistem'} · {office.moment(line.at)}</p>
          {line.note && <p className="mt-1 break-words whitespace-pre-line">{line.note}</p>}
        </li>)}</ol></CardContent>
      </Card>
    </div>
    {ask && <NoteDialog ask={ask} onClose={() => setAsk(null)} />}
    {changing && <ChangeSheet booking={booking} onClose={() => setChanging(false)} />}
  </div>
}
