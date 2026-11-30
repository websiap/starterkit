/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatTotal, type CourseSummary } from '@/features/lms/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'

export const STATUS = { draft: 'Draf', published: 'Terbit' } as const

/** `/admin/courses`: every course, drafts included (a handful, so no paging). */
export default function CourseList() {
  const { data, error } = useQuery<CourseSummary[]>({ queryKey: ['/api/admin/lms/courses'] })
  const [removing, setRemoving] = useState<CourseSummary | null>(null)

  async function remove(course: CourseSummary) {
    await request(`/api/admin/lms/courses/${course.id}`, 'DELETE')
    toast.success('Kursus dihapus.')
  }

  return <div className="space-y-6">
    <PageHeader title="Kursus" description="Buat kursus, susun kurikulumnya, lalu terbitkan. Draf hanya terlihat oleh admin."
      actions={<Button asChild><Link to="/admin/courses/new"><Plus />Kursus baru</Link></Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-48 w-full" />}
    {data?.length === 0 && <EmptyState icon={BookOpen} title="Belum ada kursus" description="Mulai dengan satu kursus, lalu tambahkan topik dan pelajarannya."
      action={<Button asChild><Link to="/admin/courses/new"><Plus />Kursus baru</Link></Button>} />}
    {data && data.length > 0 && <div className="overflow-hidden rounded-lg border bg-card">
      <Table>
        <TableHeader><TableRow>
          <TableHead>Judul</TableHead>
          <TableHead className="hidden sm:table-cell">Status</TableHead>
          <TableHead className="hidden text-right md:table-cell">Pelajaran</TableHead>
          <TableHead className="hidden text-right md:table-cell">Durasi</TableHead>
          <TableHead className="w-12"><span className="sr-only">Aksi</span></TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {data.map((course) => <TableRow key={course.id}>
            <TableCell className="max-w-0 sm:max-w-none">
              <Link to={`/admin/courses/${course.id}`} className="block truncate font-medium hover:text-primary hover:underline">{course.title}</Link>
              <span className="block truncate text-xs text-muted-foreground">/courses/{course.slug}<span className="sm:hidden"> · {STATUS[course.status]} · {course.lesson_count} pelajaran</span></span>
            </TableCell>
            <TableCell className="hidden sm:table-cell"><Badge variant={course.status === 'published' ? 'default' : 'secondary'}>{STATUS[course.status]}</Badge></TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{course.lesson_count}</TableCell>
            <TableCell className="hidden text-right text-muted-foreground md:table-cell">{course.duration_seconds ? formatTotal(course.duration_seconds) : '–'}</TableCell>
            <TableCell>
              <RowActions label={`Aksi untuk ${course.title}`}
                actions={[
                  { label: 'Edit', icon: Pencil, to: `/admin/courses/${course.id}` },
                  { label: course.status === 'published' ? 'Lihat di situs' : 'Pratinjau', icon: ExternalLink, to: `/courses/${course.slug}`, external: true },
                ]}
                danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(course) }]} />
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}”?`} description="Topik, pelajaran, pendaftaran, progres, dan catatan anggota di kursus ini ikut terhapus. Tindakan ini tidak bisa dibatalkan."
      onConfirm={() => removing && remove(removing)} />
  </div>
}
