/** @jsxImportSource react */
// `/app`: the wizard until it is finished, then the sessions that run now, come, or just ended.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, Copy, ExternalLink, FlaskConical, Hourglass, MonitorPlay } from 'lucide-react'
import { Link, useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import type { SessionCard } from '../setup'
import { useClock } from './words'
import Wizard from './Wizard'

type HomeData = { ready: boolean; sample: boolean; now: string; sessions: SessionCard[] }

export default function Home() {
  const { user } = useOutletContext<Workspace>(), ready = usePublicSettings()['ujian.ready']
  if (!ready) return user.role === 'admin' ? <Wizard /> : <EmptyState icon={Hourglass} title="RuangUjian belum disiapkan." description="Minta admin menyelesaikan pengaturan awal." />
  return <Sessions admin={user.role === 'admin'} />
}

function Sessions({ admin }: { admin: boolean }) {
  const { data, error, refetch } = useQuery<HomeData>({ queryKey: ['/api/ujian/home'] })
  if (error) return <EmptyState title="Daftar sesi tidak bisa dimuat." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  const part = (phase: SessionCard['phase']) => data?.sessions.filter(session => session.phase === phase) ?? []
  return <div className="space-y-6">
    <PageHeader title="Pengawasan" description="Sesi ujian yang sedang berjalan, akan datang, dan baru selesai." />
    {data?.sample && admin && <Sample link={data.sessions.find(session => session.name === 'Sesi contoh')?.code} />}
    {!data ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      : !data.sessions.length ? <EmptyState icon={CalendarClock} title="Belum ada sesi." description="Sesi dibuat dari ujian yang sudah terbit." />
      : <><Group title="Sedang berjalan" sessions={part('open')} /><Group title="Akan datang" sessions={part('coming')} /><Group title="Baru selesai" sessions={part('done').reverse()} /></>}
  </div>
}
export const linkOf = (code: string) => `${location.origin}/u/${code}`
export async function copyText(text: string, done: string) { try { await navigator.clipboard.writeText(text); toast.success(done) } catch { toast.error('Tidak bisa menyalin. Salin sendiri dari layar.') } }

function Group({ title, sessions }: { title: string; sessions: SessionCard[] }) {
  const { range } = useClock()
  if (!sessions.length) return null
  return <section className="space-y-3"><h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
    <ul className="grid gap-3 lg:grid-cols-2">{sessions.map(session => <li key={session.id} className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold break-words">{session.title}</h3><p className="text-sm text-muted-foreground">{[session.name, session.room].filter(Boolean).join(' · ')}</p><p className="text-sm text-muted-foreground">{range(session.starts_at, session.ends_at)}</p></div>
        {session.paused ? <Badge variant="secondary">Dijeda</Badge> : session.phase === 'open' && <Badge>Berjalan</Badge>}</div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"><span><b className="tabular-nums">{session.working}</b> mengerjakan</span><span><b className="tabular-nums">{session.submitted}</b> selesai</span>
        <Button asChild variant={session.phase === 'open' ? 'default' : 'outline'} size="sm" className="ml-auto"><Link to={`/app/pengawasan/${session.id}`}><MonitorPlay />{session.phase === 'open' ? 'Awasi' : 'Lihat'}</Link></Button>
        {session.phase !== 'done' && <Button variant="outline" size="sm" onClick={() => void copyText(linkOf(session.code), 'Tautan disalin.')}><Copy />Salin tautan</Button>}</div>
    </li>)}</ul>
  </section>
}

function Sample({ link }: { link: string | undefined }) {
  const [asking, setAsking] = useState(false)
  return <section className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4 sm:flex-row sm:items-center">
    <FlaskConical className="size-5 shrink-0 text-primary" /><div className="flex-1 text-sm"><b className="block text-base">Coba sebagai peserta</b>Buka ujian contoh di HP atau komputer ini. Isinya satu soal untuk setiap tipe.</div>
    <div className="flex flex-wrap gap-2">{link && <Button asChild className="h-10"><a href={`/u/${link}`} target="_blank" rel="noreferrer"><ExternalLink />Buka ujian contoh</a></Button>}<Button variant="outline" className="h-10" onClick={() => setAsking(true)}>Hapus contoh</Button></div>
    <ConfirmDialog open={asking} onOpenChange={setAsking} destructive title="Hapus contoh?" description="Bank soal, ujian, sesi contoh, dan semua jawaban di dalamnya dihapus." confirmLabel="Hapus contoh" onConfirm={async () => { await request('/api/ujian/sample', 'DELETE'); toast.success('Contoh dihapus.') }} />
  </section>
}
