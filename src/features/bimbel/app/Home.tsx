/** @jsxImportSource react */
import { UserX } from 'lucide-react'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { useMe } from './me'

/** Beranda: a dashboard per role. Phase 0 shows the notice for an account that is not linked yet. */
export default function Home() {
  const { me, loading } = useMe()
  if (loading) return <Skeleton className="h-40 w-full" />
  if (!me?.role) {
    return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Akun Anda belum ditautkan ke cabang atau guru. Hubungi admin." />
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={me.role === 'pusat' ? 'Ringkasan semua cabang.' : me.role === 'cabang' ? 'Ringkasan cabang Anda.' : 'Hari Anda.'} />
      <p className="text-sm text-muted-foreground">Belum ada data.</p>
    </div>
  )
}
