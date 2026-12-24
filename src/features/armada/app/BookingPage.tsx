/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Ban, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { purposeLabel, type BookingDetail, type LogAction } from '@/features/armada/contract'
import { durationText } from '@/features/armada/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailItem, DetailList } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { BookingStatus } from './BookingStatus'
import { useOffice } from './office'

const LOG: Record<LogAction, string> = {
  created: 'Pesanan dibuat', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan', reopened: 'Dibuka lagi',
  changed: 'Diubah', finished: 'Diselesaikan', ended: 'Selesai otomatis', expired: 'Kedaluwarsa',
}

export default function BookingPage() {
  const { id } = useParams()
  const url = `/api/armada/bookings/${id}`
  const { data: booking, error } = useQuery<BookingDetail>({ queryKey: [url] })
  const back = { to: '/app/pesanan', label: 'Pesanan Saya' }
  if (error) return <div className="space-y-6"><PageHeader back={back} title="Pesanan" /><Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert></div>
  if (!booking) return <div className="space-y-6"><PageHeader back={back} title={<Skeleton className="h-8 w-48" />} /><Skeleton className="h-64 w-full" /></div>
  return <Detail booking={booking} url={url} back={back} />
}

function Detail({ booking, url, back }: { booking: BookingDetail; url: string; back: { to: string; label: string } }) {
  const office = useOffice()
  const [cancelling, setCancelling] = useState(false)
  const can = (action: BookingDetail['actions'][number]) => booking.actions.includes(action)
  const early = booking.held_until < booking.ends_at
  const waiting = booking.shown === 'pending' || booking.shown === 'approved'

  return <div className="space-y-6">
    <PageHeader back={back} title={booking.car.name} description={booking.car.plate} actions={<>
      {can('again') && <Button asChild variant="outline"><Link to={`/app/pesan?ulang=${booking.id}`}><RotateCcw />Pesan Ulang</Link></Button>}
      {can('cancel') && booking.own && <Button variant="outline" onClick={() => setCancelling(true)}><Ban />Batalkan</Button>}
    </>} />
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
    <ConfirmDialog open={cancelling} onOpenChange={setCancelling} destructive title="Batalkan pesanan ini?" confirmLabel="Batalkan pesanan" cancelLabel="Kembali"
      description="Mobil langsung bisa dipesan orang lain pada waktu itu."
      onConfirm={async () => { await request(`${url}/cancel`, 'POST', {}); toast.success('Pesanan dibatalkan.') }} />
  </div>
}
