/** @jsxImportSource react */
import { PageHeader } from '@/ui/page'
import { ORGANIZER_REPORTS } from '../../contract'
import { ReportView } from './ReportView'

/** `/app/laporan` (SPEC: "Laporan"): reports across every event. */
export default function OrganizerReports() {
  return <div className="space-y-6">
    <PageHeader title="Laporan" description="Pendapatan, performa, dan kehadiran semua acara. Unduh sebagai CSV untuk diolah di spreadsheet." />
    <ReportView reports={ORGANIZER_REPORTS} base="/api/laporan" today={new Date().toLocaleDateString('en-CA')} />
  </div>
}
