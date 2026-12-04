/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, CalendarDays, CalendarRange, CheckCircle2, ChevronRight, FilePlus2, Inbox, PiggyBank, Scale, School, UserX, Wallet, type LucideIcon } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { isStaff, rupiah, type AcademicYear, type Dashboard, type NextYearStatus } from '../contract'
import { useMe } from './me'
import { PortalHome } from './Portal'

const PREPARE = '/app/persiapan'

type Task = { key: string; icon: LucideIcon; title: string; detail: string; to: string; tone?: 'warn' }

/**
 * The next year's first unfinished step, in the order the work has to happen: the year, its classes, its payment
 * types, its students (moved up or registered), their invoices; once it is ready and the active year has ended, activate it.
 */
function nextYearTask(next: NextYearStatus): Task | null {
  const base = { key: 'next-year', icon: CalendarRange }
  const done = [next.id !== null, next.classes > 0, next.types > 0, next.students > 0, next.students > 0 && next.uninvoiced === 0]
  const progress = `Langkah ${done.indexOf(false) + 1} dari 5.`
  if (next.id === null) return { ...base, title: `Siapkan tahun ajaran ${next.name}`, detail: `${progress} Buat tahun ajarannya dulu, supaya pendaftaran dan daftar ulang tahun depan bisa dicatat.`, to: PREPARE, tone: next.late ? 'warn' : undefined }
  if (next.classes === 0) return { ...base, title: `Buat kelas ${next.name}`, detail: `${progress} Nama kelas bisa sama dengan tahun ini.`, to: PREPARE }
  if (next.types === 0) return { ...base, title: `Jenis pembayaran ${next.name}`, detail: `${progress} Buat jenisnya, atau salin dari tahun ini beserta tarifnya.`, to: PREPARE }
  if (next.students === 0) return { ...base, title: `Siswa ${next.name}`, detail: `${progress} Naikkan kelas sekaligus dan daftarkan siswa baru.`, to: PREPARE }
  if (next.uninvoiced > 0) return { ...base, title: `${next.uninvoiced} siswa ${next.name} belum ditagih`, detail: `${progress} Buat tagihannya agar daftar ulang bisa dibayar.`, to: PREPARE }
  if (next.late) return { ...base, title: `Aktifkan tahun ajaran ${next.name}`, detail: 'Tahun ajaran aktif sudah berakhir. Setelah diaktifkan, semua halaman memakai tahun yang baru.', to: PREPARE, tone: 'warn' }
  return null
}

function tasksOf(d: Dashboard): Task[] {
  const tasks: Task[] = []
  if (d.pendingRequests > 0) tasks.push({ key: 'requests', icon: Inbox, title: `${d.pendingRequests} transfer menunggu verifikasi`, detail: 'Cocokkan bukti transfer wali dengan mutasi rekening, lalu setujui atau tolak.', to: '/app/verifikasi' })
  if (d.uninvoiced > 0) tasks.push({ key: 'uninvoiced', icon: FilePlus2, title: `${d.uninvoiced} siswa aktif belum ditagih`, detail: 'Tagihannya belum dibuat, jadi belum bisa dibayar dan belum masuk hitungan tunggakan.', to: '/app/siswa?tagihan=belum', tone: 'warn' })
  if (d.overpaid.students > 0) tasks.push({ key: 'overpaid', icon: Scale, title: `Lebih bayar ${rupiah(d.overpaid.amount)} pada ${d.overpaid.students} siswa`, detail: 'Pindahkan ke tagihan lain, setor ke tabungan, atau kembalikan, lewat Kasir di halaman siswanya.', to: '/app/siswa?tagihan=lebih' })
  const next = d.nextYear && nextYearTask(d.nextYear)
  if (next) tasks.push(next)
  return tasks
}

/** Beranda's list of work for the bendahara: each row opens the page where it is done. */
function Tasks({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return <p className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground"><CheckCircle2 className="size-5 text-emerald-600" />Tidak ada yang perlu ditindaklanjuti.</p>
  return (
    <section aria-labelledby="tasks-title" className="space-y-2">
      <h2 id="tasks-title" className="font-semibold">Perlu ditindaklanjuti</h2>
      <ul className="divide-y overflow-hidden rounded-lg border">
        {tasks.map(task => (
          <li key={task.key}>
            <Link to={task.to} className="flex items-center gap-3 p-4 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
              <task.icon className={task.tone === 'warn' ? 'size-5 shrink-0 text-amber-600' : 'size-5 shrink-0 text-muted-foreground'} aria-hidden />
              <span className="min-w-0 flex-1"><span className="block font-medium">{task.title}</span><span className="block text-sm text-muted-foreground">{task.detail}</span></span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A Beranda figure that opens the page behind it; `more` says where, so the card reads as something to open. */
function CardLink({ to, more, children }: { to: string; more: string; children: ReactNode }) {
  return (
    <Link to={to} className="group relative block rounded-lg transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>div]:pb-9 [&>div]:transition-colors group-hover:[&>div]:border-primary/40">
      {children}
      <span className="absolute bottom-3 left-4 inline-flex items-center gap-1 text-xs font-medium text-primary">{more}<ChevronRight className="size-3.5" aria-hidden /></span>
    </Link>
  )
}

/** Beranda: the bendahara's work to do, then today's and this month's income, arrears up to this month, savings; a kasir sees their own income. */
export default function Home() {
  const { me } = useMe()
  const board = useQuery<Dashboard>({ queryKey: ['/api/schoolpay/dashboard'], enabled: isStaff(me?.role) })
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: me?.role === 'bendahara' })
  if (!me) return <Skeleton className="h-40 w-full" />
  if (!me.role) return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Akun Anda belum tertaut ke siswa atau terdaftar sebagai kasir. Hubungi bendahara sekolah." />
  if (me.role === 'wali') return <PortalHome />
  const admin = me.role === 'bendahara'
  if (admin && years.data && years.data.items.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Beranda" description="Ringkasan pembayaran dan tabungan sekolah." />
        <EmptyState icon={School} title="Belum ada data" description="Mulai dengan membuat tahun ajaran dan kelas, lalu data siswa dan jenis pembayaran." action={<Button asChild><Link to="/app/data-sekolah">Buka Data sekolah</Link></Button>} />
      </div>
    )
  }
  const d = board.data
  const today = me.today
  const loading = board.isLoading
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={admin ? 'Pekerjaan yang menunggu, lalu ringkasan pembayaran dan tabungan sekolah.' : 'Ringkasan transaksi yang Anda catat.'}
        actions={<Button asChild><Link to="/app/kasir"><Wallet />Kasir</Link></Button>} />
      {admin && (d ? <Tasks tasks={tasksOf(d)} /> : <Skeleton className="h-24 w-full" />)}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <CardLink to={`/app/transaksi?from=${today}&to=${today}`} more="Lihat transaksi">
          <StatCard className="h-full" label={admin ? 'Pemasukan hari ini' : 'Pemasukan Anda hari ini'} icon={Wallet} loading={loading} value={rupiah(d?.incomeToday ?? 0)} hint={`${d?.transactionsToday ?? 0} transaksi tunai/transfer`} />
        </CardLink>
        <CardLink to={`/app/transaksi?from=${today.slice(0, 8)}01&to=${today}`} more="Lihat transaksi">
          <StatCard className="h-full" label={admin ? 'Pemasukan bulan ini' : 'Pemasukan Anda bulan ini'} icon={CalendarDays} loading={loading} value={rupiah(d?.incomeMonth ?? 0)} />
        </CardLink>
        <CardLink to="/app/laporan?tab=tunggakan" more="Lihat per siswa">
          <StatCard className="h-full" label="Tunggakan" icon={AlertCircle} loading={loading} value={rupiah(d?.arrears ?? 0)} hint={d?.arrearsMonthLabel ? `sampai ${d.arrearsMonthLabel}` : undefined} />
        </CardLink>
        <CardLink to="/app/laporan?tab=tabungan" more="Lihat per kelas">
          <StatCard className="h-full" label="Saldo tabungan" icon={PiggyBank} loading={loading} value={rupiah(d?.savings ?? 0)} />
        </CardLink>
      </div>
    </div>
  )
}
