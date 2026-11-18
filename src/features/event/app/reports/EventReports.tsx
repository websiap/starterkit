/** @jsxImportSource react */
import { EVENT_REPORTS } from '../../contract'
import { fromUtc } from '../../recurrence'
import { EventWorkspace, useEvent } from '../EventWorkspace'
import { ReportView } from './ReportView'

/** `/app/acara/:id/laporan` (SPEC: "Laporan"): the event's reports. */
export default function EventReportsPage() {
  return <EventWorkspace><EventReports /></EventWorkspace>
}

function EventReports() {
  const event = useEvent()
  return <div className="space-y-6">
    <div className="space-y-1"><h2 className="text-xl font-semibold">Laporan</h2><p className="text-sm text-muted-foreground">Penjualan per tiket, per hari, dan ringkasan tiap jadwal. Unduh sebagai CSV untuk diolah di spreadsheet.</p></div>
    <ReportView reports={EVENT_REPORTS} base={`/api/acara/${event.id}/laporan`} today={fromUtc(new Date().toISOString(), event.timezone).day} />
  </div>
}
