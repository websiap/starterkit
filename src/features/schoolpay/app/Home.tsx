/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, CalendarDays, FilePlus2, Inbox, PiggyBank, School, UserX, Wallet } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { isStaff, rupiah, type AcademicYear, type Dashboard } from '../contract'
import { useMe } from './me'
import { PortalHome } from './Portal'

/** Beranda: today's and this month's income, arrears up to this month, savings; a kasir sees their own income. */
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
  const loading = board.isLoading
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description={admin ? 'Ringkasan pembayaran dan tabungan sekolah.' : 'Ringkasan transaksi yang Anda catat.'}
        actions={<Button asChild><Link to="/app/kasir"><Wallet />Kasir</Link></Button>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={admin ? 'Pemasukan hari ini' : 'Pemasukan Anda hari ini'} icon={Wallet} loading={loading} value={rupiah(d?.incomeToday ?? 0)} hint={`${d?.transactionsToday ?? 0} transaksi tunai/transfer`} />
        <StatCard label={admin ? 'Pemasukan bulan ini' : 'Pemasukan Anda bulan ini'} icon={CalendarDays} loading={loading} value={rupiah(d?.incomeMonth ?? 0)} />
        <StatCard label="Tunggakan" icon={AlertCircle} loading={loading} value={rupiah(d?.arrears ?? 0)} hint={d?.arrearsMonthLabel ? <Link className="underline-offset-4 hover:underline" to="/app/laporan?tab=tunggakan">sampai {d.arrearsMonthLabel}</Link> : undefined} />
        <StatCard label="Saldo tabungan" icon={PiggyBank} loading={loading} value={rupiah(d?.savings ?? 0)} hint={<Link className="underline-offset-4 hover:underline" to="/app/laporan?tab=tabungan">per kelas</Link>} />
      </div>
      {admin && (d?.uninvoiced ?? 0) > 0 && (
        <Link to="/app/siswa?tagihan=belum" className="flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"><FilePlus2 className="size-5" /><span><strong>{d!.uninvoiced} siswa aktif belum ditagih</strong> tahun ini. Tunggakan di atas belum menghitung mereka.</span></Link>
      )}
      {admin && (d?.pendingRequests ?? 0) > 0 && (
        <Link to="/app/verifikasi" className="flex items-center gap-3 rounded-lg border p-4 hover:bg-accent"><Inbox className="size-5" /><span><strong>{d!.pendingRequests}</strong> transfer dari wali menunggu verifikasi.</span></Link>
      )}
    </div>
  )
}
