/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { PURPOSES, purposeLabel, type Booking, type BookingPage, type Car } from '@/features/armada/contract'
import type { ListPage } from '@/features/list/contract'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { AreaLink } from '../app/AreaLink'
import { BookingStatus } from '../app/BookingStatus'
import { BookingTabs, FIRST_TAB } from '../app/BookingTabs'
import { approveAsk, NoteDialog, rejectAsk, type Ask } from '../app/NoteDialog'
import { useOffice } from '../app/office'

const EXTRA = ['tab'], FACET_IDS = ['car', 'purpose']

export default function AllBookings() {
  const office = useOffice()
  const [params] = useSearchParams()
  const tab = params.get('tab') || FIRST_TAB, queue = tab === FIRST_TAB
  // The same defaults as the server's list: the queue by start, the other tabs newest first.
  const table = useDataTable<Booking>({ endpoint: '/api/admin/armada/bookings', facets: FACET_IDS, defaultSort: queue ? 'start' : '-created', extra: EXTRA })
  const { data: cars } = useQuery<ListPage<Car>>({ queryKey: ['/api/admin/armada/cars?size=100'] })
  const [ask, setAsk] = useState<Ask | null>(null)
  const facets: Facet[] = [
    { id: 'car', title: 'Mobil', options: (cars?.items ?? []).map((car) => ({ value: String(car.id), label: `${car.name} (${car.plate})` })) },
    { id: 'purpose', title: 'Keperluan', options: PURPOSES.map(({ value, label }) => ({ value, label })) },
  ]
  const answer = (booking: Booking) => <div className="flex gap-2">
    <Button size="sm" onClick={() => setAsk(approveAsk(booking.id, booking.booker.name))}>Setujui</Button>
    <Button size="sm" variant="outline" onClick={() => setAsk(rejectAsk(booking.id, booking.booker.name))}>Tolak</Button>
  </div>

  const columns: Column<Booking>[] = [
    { id: 'start', header: 'Waktu', sortable: true, className: 'whitespace-normal', cell: (booking) => <div className="space-y-1.5 leading-snug">
      <AreaLink to={`/app/semua-pesanan/${booking.id}`} className="font-medium hover:text-primary hover:underline">{office.range(booking.starts_at, booking.ends_at)}</AreaLink>
      <div className="space-y-1.5 md:hidden">
        <p className="text-sm">{booking.booker.name} · {purposeLabel(booking.purpose)}</p>
        <p className="text-sm text-muted-foreground">{booking.car.name} · {booking.car.plate}</p>
        <BookingStatus booking={booking} />
        {queue && answer(booking)}
      </div>
    </div> },
    { id: 'booker', header: 'Pemesan', className: 'hidden md:table-cell', cell: (booking) => <div className="leading-tight">{booking.booker.name}<p className="text-sm text-muted-foreground">{purposeLabel(booking.purpose)}</p></div> },
    { id: 'car', header: 'Mobil', className: 'hidden md:table-cell', cell: (booking) => <div className="leading-tight">{booking.car.name}<p className="text-sm text-muted-foreground">{booking.car.plate}</p></div> },
    { id: 'destination', header: 'Tujuan', className: 'hidden max-w-56 truncate xl:table-cell', cell: (booking) => booking.destination },
    { id: 'status', header: 'Status', className: 'hidden md:table-cell', cell: (booking) => <BookingStatus booking={booking} /> },
    ...(queue ? [{ id: 'answer', header: <span className="sr-only">Jawaban</span>, className: 'hidden md:table-cell', cell: answer }] : []),
  ]

  return <div className="space-y-6">
    <PageHeader title="Semua Pesanan" description="Setujui atau tolak pesanan pegawai, dan lihat semua pemakaian mobil." />
    <BookingTabs tab={tab} counts={(table.data as BookingPage | undefined)?.counts} onChange={(next) => table.setExtra({ tab: next === FIRST_TAB ? '' : next })} />
    <DataTable table={table} columns={columns} facets={facets} rowKey={(booking) => booking.id} searchPlaceholder="Cari nama, nomor, atau mobil…" empty={queue ? 'Tidak ada pesanan yang menunggu.' : 'Tidak ada pesanan di sini.'} />
    {ask && <NoteDialog ask={ask} onClose={() => setAsk(null)} />}
  </div>
}
