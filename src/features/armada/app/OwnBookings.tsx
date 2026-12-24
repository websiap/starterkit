/** @jsxImportSource react */
import { CalendarPlus } from 'lucide-react'
import { purposeLabel, type Booking, type BookingPage } from '@/features/armada/contract'
import { Button } from '@/ui/components/button'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { AreaLink } from './AreaLink'
import { BookingStatus } from './BookingStatus'
import { BookingTabs, FIRST_TAB } from './BookingTabs'
import { useOffice } from './office'

const EXTRA = ['tab']

export default function OwnBookings() {
  const office = useOffice()
  const table = useDataTable<Booking>({ endpoint: '/api/armada/bookings', defaultSort: '-created', extra: EXTRA })
  const tab = table.extra.tab || FIRST_TAB

  const columns: Column<Booking>[] = [
    { id: 'start', header: 'Waktu', sortable: true, className: 'whitespace-normal', cell: (booking) => <div className="space-y-1 leading-snug">
      <AreaLink to={`/app/pesanan/${booking.id}`} className="font-medium hover:text-primary hover:underline">{office.range(booking.starts_at, booking.ends_at)}</AreaLink>
      <p className="text-sm text-muted-foreground md:hidden">{booking.car.name} · {booking.car.plate}</p>
      <div className="md:hidden"><BookingStatus booking={booking} /></div>
    </div> },
    { id: 'car', header: 'Mobil', className: 'hidden md:table-cell', cell: (booking) => <div className="leading-tight">{booking.car.name}<p className="text-sm text-muted-foreground">{booking.car.plate}</p></div> },
    { id: 'destination', header: 'Tujuan', className: 'hidden max-w-64 lg:table-cell', cell: (booking) => <div className="leading-tight"><p className="truncate">{booking.destination}</p><p className="text-sm text-muted-foreground">{purposeLabel(booking.purpose)}</p></div> },
    { id: 'status', header: 'Status', className: 'hidden md:table-cell', cell: (booking) => <BookingStatus booking={booking} /> },
  ]

  return <div className="space-y-6">
    <PageHeader title="Pesanan Saya" description="Semua pesanan mobil Anda." actions={<Button asChild><AreaLink to="/app/pesan"><CalendarPlus />Pesan Mobil</AreaLink></Button>} />
    <BookingTabs tab={tab} counts={(table.data as BookingPage | undefined)?.counts} onChange={(next) => table.setExtra({ tab: next === FIRST_TAB ? '' : next })} />
    <DataTable table={table} columns={columns} rowKey={(booking) => booking.id} searchPlaceholder="Cari mobil atau tujuan…" empty="Tidak ada pesanan di sini." />
  </div>
}
