/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { CalendarPlus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'

// The organizer dashboard (SPEC: "Organizer dashboard"). KPIs, upcoming events, and recent orders come in phase 6;
// until there are events it shows the first-run card.
export default function Dashboard() {
  return <div className="space-y-6">
    <PageHeader title="Dasbor" description="Ringkasan penjualan dan acara mendatang Anda." />
    <EmptyState icon={CalendarPlus} title="Selamat datang"
      description="Mulai dengan membuat acara pertama: tambahkan tiket, atur halamannya, lalu publikasikan."
      action={<Button asChild><Link to="/app/acara">Ke daftar acara</Link></Button>} />
  </div>
}
