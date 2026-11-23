/** @jsxImportSource react */
// The team home: the work waiting in the donation queue, as counts that link into it.
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ClipboardCheck, HandCoins, Megaphone } from 'lucide-react'
import type { TeamSummary } from '@/features/donations/settlement'
import { request, type Workspace } from '@/ui/shared'

function Alert({ to, icon, title, note }: { to: string; icon: React.ReactNode; title: string; note: string }) {
  return <Link to={to} className="flex items-center gap-3 rounded-lg border p-3 hover:bg-accent">
    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">{icon}</div>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium">{title}</p>
      <p className="truncate text-xs text-muted-foreground">{note}</p>
    </div>
    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
  </Link>
}

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const { data } = useQuery<TeamSummary>({
    queryKey: ['/api/operasional/ringkasan'],
    queryFn: () => request<TeamSummary>('/api/operasional/ringkasan', 'GET'),
  })
  const quiet = data && data.donationsWaiting === 0 && data.proofsWaiting === 0
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Beranda</h1>
      <p className="text-sm text-muted-foreground">Halo{user.display_name ? `, ${user.display_name}` : ''}.</p>
    </div>
    {data && <section className="max-w-xl space-y-2" aria-label="Pekerjaan tim">
      <h2 className="text-sm font-medium text-muted-foreground">{quiet ? 'Tidak ada donasi yang menunggu.' : 'Perlu ditindaklanjuti'}</h2>
      {data.proofsWaiting > 0 && <Alert to="/app/donasi?status=open" icon={<ClipboardCheck className="size-4" />}
        title={`${data.proofsWaiting} bukti transfer menunggu`} note="Periksa sebelum menandai lunas" />}
      {data.donationsWaiting > 0 && <Alert to="/app/donasi?status=open" icon={<HandCoins className="size-4" />}
        title={`${data.donationsWaiting} donasi menunggu pembayaran`} note="Ingatkan donatur lewat tombol WhatsApp di detail donasi" />}
      {user.role === 'admin' && <Alert to="/admin/kampanye" icon={<Megaphone className="size-4" />}
        title={`${data.activeCampaigns} kampanye tayang`} note="Kelola kampanye, formulir dan kabar" />}
    </section>}
  </div>
}
