/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, Banknote, CalendarDays, CalendarRange, CheckCircle2, ChevronRight, FilePlus2, Inbox, PiggyBank, Scale, School, UserX, Wallet, type LucideIcon } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { isStaff, rupiah, type Dashboard, type NextYearStatus, type SetupStatus } from '../contract'
import { request } from '@/ui/shared'
import { DemoBanner } from './DemoMark'
import { useMe } from './me'
import { Onboarding } from './Onboarding'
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

/** A kasir's work: transfers to check (they may verify) and the day's cash to hand over to the bendahara. */
function cashierTasks(d: Dashboard): Task[] {
  const tasks: Task[] = []
  if (d.pendingRequests > 0) tasks.push({ key: 'requests', icon: Inbox, title: `${d.pendingRequests} transfer menunggu verifikasi`, detail: 'Cocokkan bukti transfer wali dengan mutasi rekening, lalu setujui atau tolak.', to: '/app/verifikasi' })
  if (d.cashToday > 0) tasks.push({ key: 'cash', icon: Banknote, title: `Setor uang tunai ${rupiah(d.cashToday)} hari ini`, detail: 'Uang tunai yang Anda terima hari ini, untuk diserahkan ke bendahara. Rinciannya di Rekap kas harian.', to: '/app/laporan' })
  return tasks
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

type Step = { title: string; detail: string; to: string; done: boolean }

/**
 * After the onboarding wizard (SPEC 13.1): what is still open, each opening the page where it is done, with "Lanjutkan
 * panduan" for the wizard's own steps and "Sembunyikan". The dashboard stops sending it once every item is done or it is hidden.
 */
function Setup({ setup, onResume }: { setup: SetupStatus; onResume: () => void }) {
  const { year } = setup
  const yearLink = year.id ? `/app/data-sekolah?tahun=${year.id}` : '/app/data-sekolah'
  const steps: Step[] = [
    { title: `Buat kelas${year.name ? ` ${year.name}` : ''}`, detail: 'Misalnya 7A, 7B, 8A, masing-masing dengan tingkatnya.', to: yearLink, done: year.classes > 0 },
    { title: 'Buat jenis pembayaran dan tarifnya', detail: 'Misalnya SPP (bulanan) dan Uang Gedung (sekali bayar). Tarif bisa dibedakan per tingkat.', to: '/app/jenis-pembayaran', done: year.types > 0 },
    { title: 'Masukkan data siswa', detail: 'Tambah satu per satu atau tempel dari spreadsheet, lengkap dengan kelasnya.', to: '/app/siswa', done: year.students > 0 },
    { title: 'Buat tagihan siswa', detail: year.students > 0 && year.uninvoiced > 0 ? `${year.uninvoiced} siswa belum ditagih.` : 'Dibuat dari jenis pembayaran, untuk semua siswa sekaligus.', to: '/app/jenis-pembayaran', done: year.students > 0 && year.uninvoiced === 0 },
    { title: 'Catat pembayaran pertama', detail: 'Di Kasir: pilih siswa, centang tagihan yang dibayar, simpan, lalu cetak kuitansinya.', to: '/app/kasir', done: setup.transactions > 0 },
    { title: 'Rekening transfer', detail: 'Tambahkan metode transfer (misalnya Transfer BSI) bila wali bisa membayar lewat bank.', to: '/app/data-sekolah?tab=metode', done: setup.transferMethods > 0 },
    { title: 'Akun kasir', detail: 'Bila ada petugas lain yang ikut mencatat pembayaran.', to: '/app/data-sekolah?tab=kasir', done: setup.cashiers > 0 },
  ]
  const wizardOpen = steps.slice(0, 4).some(step => !step.done)
  const current = steps.findIndex(step => !step.done)
  const done = steps.filter(step => step.done).length
  const [hiding, setHiding] = useState(false)
  return (
    <section aria-labelledby="setup-title" className="space-y-3 rounded-lg border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 id="setup-title" className="text-lg font-semibold">Lanjutkan persiapan</h2>
          <p className="text-sm text-muted-foreground">{done} dari {steps.length} selesai. Kartu ini hilang sendiri setelah semuanya selesai.</p>
        </div>
        <div className="flex gap-2">
          {wizardOpen && <Button size="sm" onClick={onResume}>Lanjutkan panduan</Button>}
          <Button size="sm" variant="ghost" disabled={hiding} onClick={() => { setHiding(true); void request('/api/schoolpay/onboarding/hide', 'POST').finally(() => setHiding(false)) }}>Sembunyikan</Button>
        </div>
      </div>
      <ol className="space-y-1">
        {steps.map((step, index) => <StepRow key={step.title} step={step} number={index + 1} current={index === current} />)}
      </ol>
    </section>
  )
}

function StepRow({ step, number, current = false }: { step: Step; number?: number; current?: boolean }) {
  return (
    <li className={current ? 'flex items-start gap-3 rounded-md bg-accent/60 p-3' : 'flex items-start gap-3 p-3'}>
      {step.done
        ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-label="Selesai" />
        : <span className={current ? 'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground' : 'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-xs text-muted-foreground'}>{number ?? '·'}</span>}
      <span className="min-w-0 flex-1">
        <span className={step.done ? 'block text-muted-foreground line-through decoration-muted-foreground/40' : 'block font-medium'}>{step.title}</span>
        {!step.done && <span className="block text-sm text-muted-foreground">{step.detail}</span>}
      </span>
      {!step.done && <Button asChild size="sm" variant={current ? 'default' : 'outline'} className="shrink-0"><Link to={step.to}>{current ? 'Mulai' : 'Buka'}<ChevronRight /></Link></Button>}
    </li>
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
  const [wizard, setWizard] = useState(false)
  const board = useQuery<Dashboard>({ queryKey: ['/api/schoolpay/dashboard'], enabled: isStaff(me?.role) && !me?.onboarding })
  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role === 'bendahara' && (me.onboarding || wizard)) return <Onboarding onClose={me.onboarding ? undefined : () => setWizard(false)} />
  if (me.role === 'kasir' && !me.ready) return <EmptyState icon={School} title="Sekolah belum disiapkan" description="Bendahara sedang menyiapkan data sekolah: tahun ajaran, kelas, tarif, dan siswa. Kasir bisa dipakai setelah itu." />
  if (!me.role) return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Akun Anda belum tertaut ke siswa atau terdaftar sebagai kasir. Hubungi bendahara sekolah." />
  if (me.role === 'wali') return <PortalHome />
  const admin = me.role === 'bendahara'
  const d = board.data
  const today = me.today
  const loading = board.isLoading
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={admin ? 'Pekerjaan yang menunggu, lalu ringkasan pembayaran dan tabungan sekolah.' : 'Ringkasan transaksi yang Anda catat.'}
        actions={<Button asChild><Link to="/app/kasir"><Wallet />Kasir</Link></Button>} />
      <DemoBanner />
      {admin && d?.setup && <Setup setup={d.setup} onResume={() => setWizard(true)} />}
      {!admin && (d ? <Tasks tasks={cashierTasks(d)} /> : <Skeleton className="h-24 w-full" />)}
      {admin && (!d ? <Skeleton className="h-24 w-full" /> : d.setup ? tasksOf(d).some(task => task.key !== 'uninvoiced') && <Tasks tasks={tasksOf(d).filter(task => task.key !== 'uninvoiced')} /> : <Tasks tasks={tasksOf(d)} />)}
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
