/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, ExternalLink, FilePen, FileText, PenLine } from 'lucide-react'
import type { PostStats } from '@/features/blog/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { date, type Workspace } from '@/ui/shared'

/** `/admin` and `/app`: counts of posts by state, the latest drafts, and the first actions. */
export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  if (user.role !== 'admin') return <Alert><AlertDescription>Blog ini dikelola oleh admin. Akun Anda tidak punya akses ke dashboard.</AlertDescription></Alert>
  return <AdminDashboard name={user.display_name || user.username} />
}

function AdminDashboard({ name }: { name: string }) {
  const { data: stats, error } = useQuery<PostStats>({ queryKey: ['/api/admin/blog/stats'] })
  return <div className="space-y-6">
    <PageHeader title="Dashboard" description={`Halo, ${name}. Tulis, jadwalkan, dan terbitkan artikel dari sini.`}
      actions={<>
        <Button variant="outline" asChild><a href="/" target="_blank" rel="noreferrer"><ExternalLink />Lihat situs</a></Button>
        <Button asChild><Link to="/admin/posts/new"><PenLine />Tulis artikel</Link></Button>
      </>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Terbit" value={stats?.published} icon={FileText} loading={!stats && !error} />
      <StatCard label="Terjadwal" value={stats?.scheduled} icon={CalendarClock} loading={!stats && !error} />
      <StatCard label="Draf" value={stats?.draft} icon={FilePen} loading={!stats && !error} />
    </div>
    <Card>
      <CardHeader><CardTitle>Draf terbaru</CardTitle></CardHeader>
      <CardContent>
        {stats && !stats.drafts.length && <EmptyState icon={FilePen} title="Tidak ada draf." description="Semua tulisan sudah terbit. Mulai ide berikutnya." />}
        <ul className="divide-y">
          {stats?.drafts.map((draft) => <li key={draft.id} className="flex items-center justify-between gap-4 py-2">
            <Link className="min-w-0 truncate font-medium hover:text-primary hover:underline" to={`/admin/posts/${draft.id}/edit`}>{draft.title}</Link>
            <span className="shrink-0 text-sm text-muted-foreground">{date.format(new Date(draft.updated_at))}</span>
          </li>)}
        </ul>
      </CardContent>
    </Card>
  </div>
}
