/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { gradeLabel, type MyStudent } from '../contract'
import { STATUS_LABEL } from './labels'
import { useMe } from './me'

/** "Siswa saya" for a teacher: name, class, level and branch. Nothing about parents or money. */
export default function MyStudents() {
  const { me, loading } = useMe()
  const query = useQuery<{ items: MyStudent[] }>({ queryKey: ['/api/bimbel/me/students'], enabled: me?.role === 'guru' })
  if (loading || query.isLoading) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'guru') return <EmptyState icon={Users} title="Halaman ini untuk guru" description="Admin melihat siswa di menu Siswa." />
  const items = query.data?.items ?? []
  return (
    <div className="space-y-6">
      <PageHeader title="Siswa saya" description={`${items.length} siswa yang Anda ajar.`} />
      {items.length === 0 ? <EmptyState icon={Users} title="Belum ada siswa" description="Admin cabang akan menugaskan siswa kepada Anda." /> : (
        <ul className="divide-y rounded-lg border">
          {items.map(student => (
            <li key={student.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0"><div className="truncate font-medium">{student.name}</div><div className="text-sm text-muted-foreground">{gradeLabel(student.grade)} · {student.level} · {student.branchName}</div></div>
              {student.status !== 'aktif' && <Badge variant="secondary">{STATUS_LABEL[student.status]}</Badge>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
