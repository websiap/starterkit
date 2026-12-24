/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, Banknote, CalendarDays, ChevronRight, ClipboardCheck, QrCode, UserCheck, UserX, Users } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { StatCard } from '@/ui/StatCard'
import { EmptyState, PageHeader } from '@/ui/page'
import { ATTENDANCE_LABEL, MONTH_NAMES, clock, gradeLabel, rupiah, type BranchCard, type BranchDashboard, type CentralDashboard, type Dashboard, type LessonStrip, type TeacherDashboard, type Unpriced, type WaitingSum } from '../contract'
import { branchParam, useBranch } from './branch'
import { BigMoney, Warn } from './fields'
import { IncomeChart } from './IncomeChart'
import { Quota } from './Quota'
import { LESSONS_URL } from './StudentAttendance'

/** Only the central admin gets rows: they set the prices. */
function MissingPrices({ rows }: { rows: Unpriced[] }) {
  if (rows.length === 0) return null
  const missing = [...new Set(rows.map(row => `${row.feeName} ${gradeLabel(row.grade)}`))]
  return <Alert><AlertTriangle className="size-4" /><AlertDescription><span>Harga belum diatur untuk {missing.slice(0, 5).join(', ')}{missing.length > 5 && ` dan ${missing.length - 5} lagi`}, jadi {new Set(rows.map(row => row.studentName)).size} siswa belum ditagih. <Link className="underline" to="/app/program">Atur harga</Link></span></AlertDescription></Alert>
}

const WaitingTransfers = ({ waiting }: { waiting: WaitingSum }) => waiting.count > 0 &&
  <Warn>{waiting.count} transfer menunggu verifikasi, total {rupiah(waiting.amount)}. <Link className="font-medium underline" to="/app/transfer">Buka Transfer</Link></Warn>

function BranchTile({ card }: { card: BranchCard }) {
  const { setBranch } = useBranch()
  return (
    <Card className={card.active ? undefined : 'opacity-60'}>
      <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
        <div><CardTitle className="text-base">{card.name}</CardTitle><p className="text-xs text-muted-foreground">{card.code}{card.active ? '' : ' · nonaktif'}</p></div>
        <Button size="sm" variant="outline" onClick={() => setBranch(card.branchId)}>Buka</Button>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <div><dt className="text-xs text-muted-foreground">Siswa aktif</dt><dd className="text-lg font-semibold tabular-nums">{card.students}{card.unassigned > 0 && <span className="ml-1 text-xs font-normal text-amber-700">({card.unassigned} tanpa guru)</span>}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Guru</dt><dd className="text-lg font-semibold tabular-nums">{card.teachers}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Pemasukan bulan ini</dt><dd className="font-semibold tabular-nums">{rupiah(card.income)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Tunggakan</dt><dd className="font-semibold tabular-nums">{rupiah(card.overdueAmount)}<span className="ml-1 text-xs font-normal text-muted-foreground">({card.overdueStudents} siswa)</span></dd></div>
        </dl>
        <div><div className="mb-1 text-xs text-muted-foreground">Pemakaian kuota guru</div>{card.slotsTotal > 0 ? <Quota used={card.slotsUsed} quota={card.slotsTotal} className="w-full" /> : <p className="text-xs text-muted-foreground">Belum ada guru.</p>}</div>
        <p className="text-xs text-muted-foreground">Absensi hari ini: {card.arrivedToday} dari {card.scheduledToday} guru sudah datang.</p>
      </CardContent>
    </Card>
  )
}

function Central({ data }: { data: CentralDashboard }) {
  if (data.cards.length === 0) return <EmptyState icon={Users} title="Belum ada cabang" description="Buat cabang pertama untuk mulai mencatat siswa, guru, dan kas." action={<Button asChild><Link to="/app/cabang">Buat cabang</Link></Button>} />
  const income = data.cards.reduce((sum, card) => sum + card.income, 0)
  return (
    <div className="space-y-6">
      <WaitingTransfers waiting={data.waiting} />
      <MissingPrices rows={data.unpriced} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Siswa aktif" value={data.cards.reduce((sum, card) => sum + card.students, 0)} icon={Users} />
        <StatCard label="Guru aktif" value={data.cards.reduce((sum, card) => sum + card.teachers, 0)} icon={UserCheck} />
        <StatCard label={`Pemasukan ${MONTH_NAMES[data.month.month]}`} value={<BigMoney value={income} />} icon={Banknote} />
        <StatCard label="Tunggakan" value={<BigMoney value={data.cards.reduce((sum, card) => sum + card.overdueAmount, 0)} />} icon={AlertTriangle} />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.cards.map(card => <BranchTile key={card.branchId} card={card} />)}</div>
      <Card><CardHeader><CardTitle className="text-base">Pemasukan dan pengeluaran, 6 bulan terakhir</CardTitle></CardHeader><CardContent><IncomeChart points={data.chart} /></CardContent></Card>
    </div>
  )
}

function BranchHome({ data }: { data: BranchDashboard }) {
  const bills = data.invoices
  return (
    <div className="space-y-6">
      <WaitingTransfers waiting={data.waiting} />
      <MissingPrices rows={data.unpriced} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Siswa aktif" value={data.card.students} hint={data.card.unassigned > 0 ? `${data.card.unassigned} belum punya guru` : 'Semua sudah punya guru'} icon={Users} />
        <StatCard label="Guru" value={data.card.teachers} hint={`${data.card.slotsUsed} dari ${data.card.slotsTotal} tempat terisi`} icon={UserCheck} />
        <StatCard label={`Pemasukan ${MONTH_NAMES[data.month.month]}`} value={<BigMoney value={data.card.income} />} hint={`Pengeluaran ${rupiah(data.card.expense)}`} icon={Banknote} />
        <StatCard label="Tunggakan" value={<BigMoney value={data.card.overdueAmount} />} hint={`${data.card.overdueStudents} siswa`} icon={AlertTriangle} />
      </div>
      <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
        <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Siswa belum punya guru</CardTitle><Button asChild size="sm" variant="outline"><Link to="/app/guru">Bagi guru</Link></Button></CardHeader><CardContent>
          {data.unassignedStudents.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> : <ul className="divide-y text-sm">{data.unassignedStudents.map(student => <li key={student.id} className="flex justify-between py-1.5"><span>{student.name}</span><span className="text-muted-foreground">{gradeLabel(student.grade)} · {student.level}</span></li>)}</ul>}</CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Guru yang masih punya tempat</CardTitle></CardHeader><CardContent>
          {data.freeTeachers.length === 0 ? <p className="text-sm text-muted-foreground">Semua guru penuh.</p> : <ul className="space-y-2 text-sm">{data.freeTeachers.map(teacher => <li key={teacher.id} className="flex items-center justify-between gap-3"><span>{teacher.name}</span><Quota used={teacher.used} quota={teacher.quota} /></li>)}</ul>}</CardContent></Card>
        <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Sesi hari ini</CardTitle><Button asChild size="sm" variant="outline"><Link to="/app/jadwal">Jadwal</Link></Button></CardHeader><CardContent>
          {data.todaySessions.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada sesi.</p> : <ul className="divide-y text-sm">{data.todaySessions.map(item => <li key={item.id} className="flex gap-3 py-1.5"><span className="w-28 shrink-0 tabular-nums">{clock(item.startMin)}–{clock(item.endMin)}</span><span className="truncate">{item.teacherName}{item.studentName && <span className="text-muted-foreground"> · {item.studentName}</span>}</span></li>)}</ul>}</CardContent></Card>
        <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Kehadiran guru hari ini</CardTitle><Button asChild size="sm" variant="outline"><Link to="/app/presensi">Presensi</Link></Button></CardHeader><CardContent>
          <p className="text-sm">{data.attendance.arrived} dari {data.attendance.scheduled} guru sudah datang, {data.attendance.left} sudah pulang, {data.attendance.teachingNow} sedang mengajar.</p>
          {data.attendance.notYet > 0 && <p className="mt-1 text-sm text-amber-700">{data.attendance.notYet} guru terjadwal belum datang.</p>}</CardContent></Card>
      </div>
      <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Tagihan {MONTH_NAMES[data.month.month]}</CardTitle><Button asChild size="sm" variant="outline"><Link to="/app/spp">Tagihan</Link></Button></CardHeader><CardContent className="space-y-3">
        {bills.count === 0 ? <p className="text-sm text-muted-foreground">Belum ada tagihan yang jatuh tempo bulan ini.</p> : <>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${rupiah(bills.paid)} dari ${rupiah(bills.billed)} terbayar`}><div className="h-full bg-primary" style={{ width: `${bills.billed ? Math.min(100, (bills.paid / bills.billed) * 100) : 0}%` }} /></div>
          <p className="text-sm">{rupiah(bills.paid)} dari {rupiah(bills.billed)} terbayar.</p>
          <div className="flex flex-wrap gap-2 text-xs"><Badge>{bills.lunas} lunas</Badge><Badge variant="outline">{bills.sebagian} sebagian</Badge><Badge variant="secondary">{bills.belum_bayar} belum bayar</Badge>{bills.batal > 0 && <Badge variant="outline">{bills.batal} batal</Badge>}</div></>}</CardContent></Card>
    </div>
  )
}

/** Leads to the list while a student of today or of the days before is not recorded. */
function LessonsWaiting() {
  const { data } = useQuery<LessonStrip>({ queryKey: [`${LESSONS_URL}/days`], staleTime: 60_000 })
  const waiting = data?.days.filter(day => day.waiting) ?? []
  if (!data || waiting.length === 0) return null
  const today = waiting.some(day => day.date === data.today), before = waiting.length - (today ? 1 : 0)
  return (
    <Link to={`/app/kehadiran${today ? '' : `?tanggal=${waiting.at(-1)!.date}`}`} className="flex items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4">
      <ClipboardCheck className="size-5 shrink-0 text-warning" />
      <span className="flex-1"><span className="block font-medium">Catat kehadiran siswa</span><span className="block text-sm text-muted-foreground">{[today && 'Hari ini', before > 0 && `${before} hari sebelumnya`].filter(Boolean).join(' dan ')} belum lengkap.</span></span>
      <ChevronRight className="size-4" />
    </Link>
  )
}

function TeacherHome({ data }: { data: TeacherDashboard }) {
  const today = data.today
  return (
    <div className="space-y-6">
      <LessonsWaiting />
      <Card><CardHeader><CardTitle className="text-base">Absensi hari ini</CardTitle></CardHeader><CardContent className="space-y-3">
        <p className="text-sm">{today ? <>{ATTENDANCE_LABEL[today.status]}{today.checkIn && ` · datang ${today.checkIn}`}{today.checkOut && ` · pulang ${today.checkOut}`}</> : 'Belum absen datang.'}</p>
        {(!today || (today.status === 'hadir' && !today.checkOut)) && <Button asChild className="w-full"><Link to="/app/presensi/scan"><QrCode />{today ? 'Absen pulang' : 'Absen datang'}</Link></Button>}</CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Sesi hari ini</CardTitle><Button asChild size="sm" variant="outline"><Link to="/app/jadwal-saya"><CalendarDays />Jadwal</Link></Button></CardHeader><CardContent>
        {data.sessions.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada sesi hari ini.</p> : <ul className="divide-y text-sm">{data.sessions.map(item => <li key={item.id} className="flex gap-3 py-2"><span className="w-28 shrink-0 font-medium tabular-nums">{clock(item.startMin)}–{clock(item.endMin)}</span><span className="min-w-0 truncate">{item.studentName ?? 'Tanpa siswa'}<span className="text-muted-foreground"> · {item.branchName}</span></span></li>)}</ul>}</CardContent></Card>
      <StatCard label="Siswa saya" value={data.students} icon={Users} />
    </div>
  )
}

/** Beranda: the dashboard of the signed-in role. */
export default function Home() {
  const { me, branchId } = useBranch()
  const query = useQuery<Dashboard>({ queryKey: [`/api/bimbel/dashboard${branchParam(branchId)}`], enabled: !!me?.role, refetchInterval: 60_000 })
  if (!me) return <Skeleton className="h-40 w-full" />
  if (!me.role) return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Akun Anda belum ditautkan ke cabang atau guru. Hubungi admin." />
  const data = query.data
  const description = me.role === 'pusat' ? (branchId ? 'Ringkasan satu cabang.' : 'Ringkasan semua cabang.') : me.role === 'cabang' ? 'Ringkasan cabang Anda.' : 'Hari Anda.'
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={description} />
      {!data ? <Skeleton className="h-60 w-full" /> : data.kind === 'central' ? <Central data={data} /> : data.kind === 'branch' ? <BranchHome data={data} /> : <TeacherHome data={data} />}
    </div>
  )
}
