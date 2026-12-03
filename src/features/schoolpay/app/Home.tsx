/** @jsxImportSource react */
import { School, UserX } from 'lucide-react'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { useMe } from './me'

/** Beranda. Phase 0: the role check only; the dashboard cards come in PLAN phase 7. */
export default function Home() {
  const { me } = useMe()
  if (!me) return <Skeleton className="h-40 w-full" />
  if (!me.role) return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Akun Anda belum terdaftar sebagai kasir. Hubungi bendahara." />
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={me.role === 'bendahara' ? 'Ringkasan pembayaran dan tabungan sekolah.' : 'Ringkasan kasir hari ini.'} />
      <EmptyState icon={School} title="Belum ada data" description="Mulai dengan membuat tahun ajaran, kelas, dan data siswa." />
    </div>
  )
}
