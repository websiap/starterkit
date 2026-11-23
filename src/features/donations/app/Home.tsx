/** @jsxImportSource react */
// The team home (the "Beranda" prototype screen): the work waiting today, as counts that link into the queues.
// The alerts are in-app only — no email, WhatsApp or Telegram leaves the release (phase 12 adds senders).
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ClipboardCheck, HandCoins, ListTodo } from 'lucide-react'
import type { TeamAlerts } from '@/features/donations/tasks'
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
  // The alerts API answers a plain member with 403; the failed query simply renders nothing here.
  const { data, isLoading } = useQuery<TeamAlerts>({
    queryKey: ['/api/operasional/ringkasan'],
    queryFn: () => request<TeamAlerts>('/api/operasional/ringkasan', 'GET'),
    retry: false,
  })
  // The donation alerts lead to the donation queue, which only an administrator or a CS who may mark paid can open.
  const { data: roles } = useQuery<{ admin: boolean; cs: { canMarkPaid: boolean } | null }>({ queryKey: ['/api/akun/peran'], retry: false })
  const settles = user.role === 'admin' || roles?.cs?.canMarkPaid !== false
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Beranda</h1>
      {/* Without a profile name the login is only a number: greet plainly and point to the profile instead. */}
      <p className="text-sm text-muted-foreground">{user.display_name
        ? <>Halo, {user.display_name}.</>
        : <>Halo. <Link to="/app/akun" className="underline underline-offset-2">Lengkapi nama Anda di profil</Link> agar tim mengenali Anda.</>}</p>
    </div>
    {(data) && ((settles && (data.donationsWaiting > 0 || data.proofsWaiting > 0)) || data.tasksDue > 0)
      ? <section className="max-w-xl space-y-2" aria-label="Notifikasi tim">
        <h2 className="text-sm font-medium text-muted-foreground">Perlu ditindaklanjuti</h2>
        {settles && data.proofsWaiting > 0 && <Alert to="/app/operasional/donasi?status=open" icon={<ClipboardCheck className="size-4" />}
          title={`${data.proofsWaiting} bukti transfer menunggu`} note="Periksa sebelum menandai lunas" />}
        {settles && data.donationsWaiting > 0 && <Alert to="/app/operasional/donasi?status=open" icon={<HandCoins className="size-4" />}
          title={`${data.donationsWaiting} donasi menunggu pembayaran`} note="Kabar dan pengingat lewat Tindak lanjut" />}
        {data.tasksDue > 0 && <Alert to="/app/operasional/tugas" icon={<ListTodo className="size-4" />}
          title={`${data.tasksDue} tindak lanjut jatuh tempo`} note={data.tasksToday > data.tasksDue ? `${data.tasksToday - data.tasksDue} lagi hari ini` : 'Pengingat bayar dan ucapan terima kasih'} />}
      </section>
      : null}
  </div>
}
