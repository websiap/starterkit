/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import type { OrgGroup, OrgMember } from '@/features/alurkerja/contract'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  const { data: members } = useQuery<OrgMember[]>({ queryKey: ['/api/admin/alurkerja/members'] })
  const { data: groups } = useQuery<OrgGroup[]>({ queryKey: ['/api/admin/alurkerja/groups'] })

  const activeCount = members ? members.filter((m) => m.active).length : undefined
  const adminCount = members ? members.filter((m) => m.active && m.orgRole === 'admin').length : undefined
  const builderCount = members ? members.filter((m) => m.active && m.orgRole === 'builder').length : undefined

  const tiles = [
    { label: 'Anggota aktif', value: activeCount },
    { label: 'Admin', value: adminCount },
    { label: 'Builder', value: builderCount },
    { label: 'Grup', value: groups?.length },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan Organisasi"
        description={`Halo, ${user.display_name || user.username}. Kelola peran anggota, grup, dan pengaturan AlurKerja dari sini.`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardHeader>
              <CardDescription>{tile.label}</CardDescription>
              <CardTitle className="text-3xl tabular-nums">
                {tile.value === undefined ? <Skeleton className="h-9 w-16" /> : tile.value}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Peran &amp; Grup</CardTitle>
            <CardDescription>Tetapkan peran organisasi (Admin, Builder, User, Guest) dan kelompokkan anggota ke dalam grup tim.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild>
              <Link to="/admin/org">Kelola peran &amp; grup<ArrowRight /></Link>
            </Button>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Akun Pengguna</CardTitle>
            <CardDescription>Buat akun baru dengan sandi sementara, reset kata sandi, atau nonaktifkan akun.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild variant="outline">
              <Link to="/admin/users">Kelola pengguna<ArrowRight /></Link>
            </Button>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Log Aktivitas</CardTitle>
            <CardDescription>Pantau jejak audit append-only untuk seluruh eksekusi, persetujuan, file, dan Data Set.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button asChild variant="outline">
              <Link to="/admin/activity">Lihat log aktivitas<ArrowRight /></Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
