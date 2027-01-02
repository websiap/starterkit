/** @jsxImportSource react */
// The admin home: a card per content type and the latest articles.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { ContentTypeSummary } from '@/features/cms/content-types/contract'
import type { EntrySummary } from '@/features/cms/entries/contract'
import type { ListPage } from '@/features/list/contract'
import { date } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { StatusBadge, entryPath } from './entries/shared'
import { useAdvanced } from './NavSync'

export default function Dashboard() {
  const advanced = useAdvanced()
  const { data: types } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const { data: recent } = useQuery<ListPage<EntrySummary>>({ queryKey: ['/api/admin/types/artikel/entries?size=5&sort=updated_at'], retry: false })
  return <div className="space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2">
        <p className="text-xs font-semibold tracking-[0.2em] text-primary">RUANG UNTUK IDEMU</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Selamat datang di ruangmu.</h1>
        <p className="text-muted-foreground">Tulis, ubah, dan terbitkan isi situsmu dari sini.</p>
      </div>
      <Button asChild><Link to="/admin/types/artikel/new">＋ Tulis artikel</Link></Button>
    </div>
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Jenis konten">
      {types?.map(type => <Link key={type.id} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" to={`/admin/types/${type.id}`}>
        <Card className="h-full transition-colors hover:bg-accent/50">
          <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm font-medium text-muted-foreground">{type.label}</CardTitle><span aria-hidden="true" className="text-primary">↗</span></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground">{advanced ? `${type.fieldCount} field · skema v${type.schemaVersion}${type.hierarchical ? ' · berjenjang' : ''}` : `Lihat dan tambah ${type.label.toLowerCase()}`}</p></CardContent>
        </Card>
      </Link>)}
    </section>
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><CardTitle>Artikel terakhir diubah</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/admin/types/artikel">Semua artikel ↗</Link></Button></CardHeader>
      <CardContent>
        {!recent ? <p className="py-8 text-center text-sm text-muted-foreground" role="status">Memuat…</p>
          : recent.items.length ? <ul className="divide-y">{recent.items.map(entry => <li key={entry.id}>
            <Link className="flex items-center justify-between gap-4 rounded-md py-4 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" to={entryPath({ type: 'artikel', id: entry.id })}>
              <div className="min-w-0"><p className="truncate font-medium">{entry.title || entry.slug}</p><p className="mt-1 text-xs text-muted-foreground">{date.format(new Date(entry.updatedAt))}</p></div>
              <StatusBadge status={entry.status} />
            </Link>
          </li>)}</ul>
          : <div className="space-y-3 py-10 text-center"><h2 className="text-lg font-semibold">Cerita pertamamu menunggu.</h2><Button asChild><Link to="/admin/types/artikel/new">Tulis artikel pertama</Link></Button></div>}
      </CardContent>
    </Card>
  </div>
}
