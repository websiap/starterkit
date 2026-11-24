/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Pencil, Plus, Power, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { request } from '@/ui/shared'
import { gradeLabel, type AssignResult, type ListedStudent, type TeacherDetail } from '../contract'
import { Field } from './fields'
import { Quota } from './Quota'
import { TeacherForm } from './TeacherForm'

const DETAIL = (id: number) => `/api/bimbel/teachers/${id}`

/** A teacher's detail: profile, students against the quota, assign more in one go, account and activation. */
export function TeacherSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const query = useQuery<TeacherDetail>({ queryKey: [DETAIL(id)] })
  const teacher = query.data
  const [dialog, setDialog] = useState<'edit' | 'account' | 'reset' | 'active' | 'assign' | null>(null)
  const close = () => setDialog(null)

  return (
    <>
      <DetailDrawer open onOpenChange={(open) => { if (!open) onClose() }} title={teacher?.name ?? 'Guru'} subtitle={teacher?.employeeNo ? `No. induk ${teacher.employeeNo}` : undefined}
        status={teacher && <Badge variant={teacher.active ? 'default' : 'secondary'}>{teacher.active ? 'Aktif' : 'Nonaktif'}</Badge>}
        loading={query.isLoading} error={query.error?.message} onRetry={() => void query.refetch()}
        actions={teacher && <>
          <Button size="sm" variant="outline" onClick={() => setDialog('edit')}><Pencil />Ubah</Button>
          {teacher.userId === null
            ? <Button size="sm" variant="outline" onClick={() => setDialog('account')} disabled={!teacher.active}><UserPlus />Buat akun</Button>
            : <Button size="sm" variant="outline" onClick={() => setDialog('reset')}><KeyRound />Reset sandi</Button>}
          <Button size="sm" variant="outline" onClick={() => setDialog('active')}><Power />{teacher.active ? 'Nonaktifkan' : 'Aktifkan'}</Button>
        </>}>
        {teacher && (
          <div className="space-y-6">
            <DetailList>
              <DetailItem label="Jenjang">{teacher.levels.map(level => <Badge key={level} variant="outline" className="mr-1">{level}</Badge>)}</DetailItem>
              <DetailItem label="Cabang">{teacher.branches.map(branch => branch.name).join(', ') || '–'}</DetailItem>
              <DetailItem label="HP">{teacher.phone || '–'}</DetailItem>
              <DetailItem label="Akun">{teacher.username ?? <span className="text-muted-foreground">Belum punya akun</span>}</DetailItem>
              <DetailItem label="Alamat" wide>{teacher.address || '–'}</DetailItem>
            </DetailList>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-medium">Siswa</h3>
                <Button size="sm" onClick={() => setDialog('assign')} disabled={!teacher.active}><Plus />Tambah siswa</Button>
              </div>
              <Quota used={teacher.students} quota={teacher.quota} className="w-full" />
              {teacher.studentList.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada siswa.</p> : (
                <ul className="divide-y rounded-md border">
                  {teacher.studentList.map(student => (
                    <li key={student.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <div className="min-w-0"><div className="truncate font-medium">{student.name}</div><div className="text-xs text-muted-foreground">{gradeLabel(student.grade)} · {student.level} · {student.branchName}{student.status === 'cuti' ? ' · cuti' : ''}</div></div>
                      <Button size="sm" variant="ghost" onClick={async () => { await request(`/api/bimbel/students/${student.id}/teacher`, 'DELETE'); toast.success(`${student.name} dilepas.`) }}>Lepas</Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DetailDrawer>

      {teacher && dialog === 'edit' && <TeacherForm teacher={teacher} onClose={close} />}
      {teacher && dialog === 'account' && <AccountDialog teacher={teacher} onClose={close} />}
      {teacher && dialog === 'reset' && <ResetDialog teacher={teacher} onClose={close} />}
      {teacher && dialog === 'assign' && <AssignMore teacher={teacher} onClose={close} />}
      {teacher && <ConfirmDialog open={dialog === 'active'} onOpenChange={(open) => { if (!open) close() }} destructive={teacher.active} confirmLabel={teacher.active ? 'Nonaktifkan' : 'Aktifkan'}
        title={teacher.active ? `Nonaktifkan ${teacher.name}?` : `Aktifkan ${teacher.name}?`}
        description={teacher.active ? 'Semua siswanya dilepas dan sesinya dihapus. Riwayat absensi tetap ada. Akun loginnya ikut nonaktif.' : 'Guru bisa ditugaskan lagi dan akunnya (bila ada) bisa masuk.'}
        onConfirm={async () => { await request(`${DETAIL(teacher.id)}/active`, 'POST', { active: !teacher.active }); toast.success(teacher.active ? 'Guru dinonaktifkan.' : 'Guru diaktifkan.') }} />}
    </>
  )
}

function AccountDialog({ teacher, onClose }: { teacher: TeacherDetail; onClose: () => void }) {
  const [username, setUsername] = useState(teacher.employeeNo?.toLowerCase() ?? '')
  return (
    <FormDialog title={`Buat akun untuk ${teacher.name}`} description="Guru memakai akun ini untuk melihat jadwal dan memindai QR absensi. Kata sandi awal wajib diganti saat masuk pertama kali."
      submit="Buat akun" busyLabel="Membuat…" onClose={onClose}
      onSubmit={async (data) => { await request(`${DETAIL(teacher.id)}/account`, 'POST', { username, password: data.get('password') }); toast.success('Akun dibuat.'); onClose() }}>
      <Field label="Username" htmlFor="ta-username" hint="3–40 karakter: huruf kecil, angka, _ atau -. Bawaannya nomor induk."><Input id="ta-username" value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" /></Field>
      <Field label="Kata sandi awal" htmlFor="ta-password"><NewPasswordField id="ta-password" name="password" required login={username} /></Field>
    </FormDialog>
  )
}

function ResetDialog({ teacher, onClose }: { teacher: TeacherDetail; onClose: () => void }) {
  return (
    <FormDialog title={`Reset kata sandi ${teacher.username}`} description="Sesi aktif guru berakhir dan kata sandi baru wajib diganti saat masuk berikutnya."
      submit="Reset" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => { await request(`${DETAIL(teacher.id)}/account`, 'PUT', { password: data.get('password') }); toast.success('Kata sandi direset.'); onClose() }}>
      <Field label="Kata sandi sementara" htmlFor="tr-password"><NewPasswordField id="tr-password" name="password" required login={teacher.username ?? ''} /></Field>
    </FormDialog>
  )
}

/** Unassigned active students of the teacher's branches that the teacher could take, chosen with checkboxes and assigned in one batch. */
function AssignMore({ teacher, onClose }: { teacher: TeacherDetail; onClose: () => void }) {
  const levels = new Set<string>(teacher.levels)
  const branch = teacher.branches[0]?.id
  const query = useQuery<{ items: ListedStudent[] }>({ queryKey: [`/api/bimbel/students?guru=none&status=aktif&size=100${branch ? `&cabang=${branch}` : ''}`] })
  const candidates = (query.data?.items ?? []).filter(student => levels.has(student.level) && teacher.branches.some(item => item.id === student.branchId))
  const [chosen, setChosen] = useState<number[]>([])
  const room = Math.max(0, teacher.quota - teacher.students)
  return (
    <FormDialog title={`Tambah siswa untuk ${teacher.name}`} description={`Sisa ruang ${room} dari ${teacher.quota}. Siswa yang tidak muat atau tidak cocok dilaporkan setelahnya.`}
      submit={`Tugaskan ${chosen.length || ''}`.trim()} busyLabel="Menugaskan…" canSubmit={chosen.length > 0} onClose={onClose}
      onSubmit={async () => {
        const result = await request<AssignResult>('/api/bimbel/assign/batch', 'POST', { teacherId: teacher.id, studentIds: chosen })
        toast.success(`${result.assigned} siswa ditugaskan.`)
        for (const failure of result.failed) toast.error(`${failure.name}: ${failure.message}`)
        onClose()
      }}>
      {query.isLoading ? <p className="text-sm text-muted-foreground">Memuat…</p> : candidates.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada siswa tanpa guru yang cocok dengan jenjang dan cabang guru ini.</p> : (
        <ul className="max-h-72 divide-y overflow-auto rounded-md border">
          {candidates.map(student => (
            <li key={student.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
              <Checkbox checked={chosen.includes(student.id)} onCheckedChange={() => setChosen(chosen.includes(student.id) ? chosen.filter(id => id !== student.id) : [...chosen, student.id])} />
              <span className="flex-1 truncate">{student.name}</span><span className="text-xs text-muted-foreground">{gradeLabel(student.grade)} · {student.branchName}</span>
            </label></li>
          ))}
        </ul>
      )}
    </FormDialog>
  )
}
