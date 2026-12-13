/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { BookMarked, ExternalLink, Image, Mic2, Video } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import type { SebarAyatSummary } from '../contract'

export default function Dashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ['sebarayat', 'summary'],
    queryFn: () => request<SebarAyatSummary>('/api/admin/sebarayat/summary'),
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan SebarAyat"
        description="Kelola ayat pilihan, daftar qari, dan pantau penggunaan editor publik."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/" target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1.5 size-4" />
              Buka editor publik
            </a>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Ayat pilihan aktif"
          value={data?.curatedCount ?? 0}
          hint={data?.curatedCount === 0 ? 'Pakai bawaan (37 ayat)' : 'Tersimpan di database'}
          icon={BookMarked}
          loading={isLoading}
        />
        <StatCard
          label="Qari aktif"
          value={data?.reciterCount ?? 0}
          hint={data?.reciterCount === 0 ? 'Pakai bawaan (6 qari)' : 'Tersimpan di database'}
          icon={Mic2}
          loading={isLoading}
        />
        <StatCard
          label="Ekspor gambar"
          value={data?.imageExports ?? 0}
          hint="Total unduh & bagikan PNG"
          icon={Image}
          loading={isLoading}
        />
        <StatCard
          label="Ekspor video"
          value={data?.videoExports ?? 0}
          hint="Total render video"
          icon={Video}
          loading={isLoading}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">Ayat pilihan</h2>
          <p className="text-xs text-muted-foreground">
            Atur daftar ayat nasihat &amp; doa bertema yang tampil pada fitur “Acak ayat” dan “Pilih dari daftar”.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/sebarayat/ayat">Kelola ayat pilihan</Link>
          </Button>
        </div>

        <div className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">Qari &amp; audio murottal</h2>
          <p className="text-xs text-muted-foreground">
            Kelola daftar qari, URL audio per ayat, dan ID Quran.com untuk sinkronisasi kata di Mode Video.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/sebarayat/qari">Kelola daftar qari</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
