/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookOpen, GraduationCap, PlayCircle, Users } from 'lucide-react'
import type { Dashboard as Counts } from '@/features/lms/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import type { Workspace } from '@/ui/shared'

const number = new Intl.NumberFormat('id-ID')

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const { data, error } = useQuery<Counts>({ queryKey: ['/api/admin/lms/dashboard'] })
  const value = (key: keyof Counts) => (data ? number.format(data[key]) : error ? '–' : '')
  return <div className="space-y-6">
    <PageHeader title="Dashboard" description={`Halo, ${user.display_name || user.username}. Kelola kursus, pelajaran, dan anggota dari sini.`} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Kursus" icon={BookOpen} value={value('courses')} hint={data ? `${number.format(data.published)} terbit` : undefined} loading={!data && !error} />
      <StatCard label="Pelajaran" icon={PlayCircle} value={value('lessons')} loading={!data && !error} />
      <StatCard label="Anggota" icon={Users} value={value('members')} loading={!data && !error} />
      <StatCard label="Pendaftaran kursus" icon={GraduationCap} value={value('enrollments')} loading={!data && !error} />
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Kursus</CardTitle><CardDescription>Buat kursus, susun topik dan pelajaran, impor dari spreadsheet, lalu terbitkan.</CardDescription></CardHeader>
        <CardFooter><Button asChild><Link to="/admin/courses">Kelola kursus<ArrowRight /></Link></Button></CardFooter>
      </Card>
      <Card>
        <CardHeader><CardTitle>Pengguna</CardTitle><CardDescription>Buat akun dengan kata sandi sementara, ubah peran, nonaktifkan, atau hapus akun.</CardDescription></CardHeader>
        <CardFooter><Button variant="outline" asChild><Link to="/admin/users">Kelola pengguna<ArrowRight /></Link></Button></CardFooter>
      </Card>
    </div>
  </div>
}
