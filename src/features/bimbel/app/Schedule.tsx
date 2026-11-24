/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CalendarCog, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { ListPage } from '@/features/list/contract'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { clock, type Session, type Teacher } from '../contract'
import { WEEKDAY_NAMES } from '../settings'
import { branchParam, useBranch } from './branch'
import { SessionForm } from './SessionForm'

const ALL = '_all'

function LessonDays({ weekdays, onClose }: { weekdays: number[]; onClose: () => void }) {
  const [days, setDays] = useState(weekdays)
  return (
    <FormDialog title="Hari belajar" description="Sesi hanya bisa dibuat pada hari yang dipilih. Hari yang masih punya sesi tidak bisa dimatikan."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={days.length > 0} onClose={onClose}
      onSubmit={async () => { await request('/api/bimbel/lesson-days', 'PUT', { weekdays: days }); toast.success('Hari belajar disimpan.'); onClose() }}>
      <div className="grid grid-cols-2 gap-3">
        {WEEKDAY_NAMES.slice(1).map((name, index) => {
          const day = index + 1
          return <label key={day} className="flex items-center gap-2 text-sm"><Checkbox checked={days.includes(day)} onCheckedChange={() => setDays(days.includes(day) ? days.filter(d => d !== day) : [...days, day])} />{name}</label>
        })}
      </div>
    </FormDialog>
  )
}

/** The week of a branch: a column per lesson day, sessions in time order. */
export default function Schedule() {
  const { me, pusat, branchId } = useBranch()
  const [teacher, setTeacher] = useState(ALL)
  const query = `${branchParam(branchId)}${teacher === ALL ? '' : `${branchId ? '&' : '?'}guru=${teacher}`}`
  const sessions = useQuery<{ items: Session[]; weekdays: number[] }>({ queryKey: [`/api/bimbel/sessions${query}`], enabled: me?.role === 'pusat' || me?.role === 'cabang' })
  const teachers = useQuery<ListPage<Teacher>>({ queryKey: [`/api/bimbel/teachers${branchParam(branchId)}${branchId ? '&' : '?'}status=aktif&size=100`], enabled: me?.role === 'pusat' || me?.role === 'cabang' })
  const [form, setForm] = useState<{ session?: Session; weekday?: number } | null>(null)
  const [removing, setRemoving] = useState<Session | null>(null)
  const [days, setDays] = useState(false)

  if (!me || sessions.isLoading) return <Skeleton className="h-60 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={CalendarDays} title="Halaman ini bukan untuk Anda" description="Guru melihat jadwalnya di Jadwal saya." />
  const data = sessions.data
  const items = data?.items ?? []
  const columns = [...new Set([...(data?.weekdays ?? []), ...items.map(item => item.weekday)])].sort((a, b) => a - b)
  const writable = branchId !== null

  return (
    <div className="space-y-6">
      <PageHeader title="Jadwal" description={branchId ? 'Sesi mingguan cabang ini.' : 'Sesi mingguan semua cabang. Pilih satu cabang untuk menambah atau mengubah sesi.'}
        actions={<>
          {pusat && <Button variant="outline" onClick={() => setDays(true)}><CalendarCog />Hari belajar</Button>}
          <Button onClick={() => setForm({})} disabled={!writable}><Plus />Sesi baru</Button>
        </>} />
      <Select value={teacher} onValueChange={setTeacher}>
        <SelectTrigger className="w-56" aria-label="Guru"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={ALL}>Semua guru</SelectItem>{teachers.data?.items.map(t => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
      </Select>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {columns.map(day => {
          const daySessions = items.filter(item => item.weekday === day)
          return (
            <section key={day} className="min-w-0 rounded-lg border bg-card">
              <header className="flex items-center justify-between border-b px-3 py-2">
                <h2 className="text-sm font-semibold">{WEEKDAY_NAMES[day]}</h2>
                <Button size="icon" variant="ghost" className="size-7" aria-label={`Sesi baru hari ${WEEKDAY_NAMES[day]}`} disabled={!writable} onClick={() => setForm({ weekday: day })}><Plus className="size-4" /></Button>
              </header>
              <ul className="space-y-2 p-2">
                {daySessions.length === 0 && <li className="px-1 py-3 text-center text-xs text-muted-foreground">Kosong</li>}
                {daySessions.map(item => (
                  <li key={item.id} className="group rounded-md border bg-background p-2 text-sm">
                    <button type="button" className="block w-full text-left" onClick={() => writable && setForm({ session: item })}>
                      <div className="font-medium tabular-nums">{clock(item.startMin)}–{clock(item.endMin)}</div>
                      <div className="truncate">{item.teacherName}</div>
                      <div className="truncate text-xs text-muted-foreground">{item.studentName ?? 'Tanpa siswa'}{!branchId && ` · ${item.branchName}`}</div>
                    </button>
                    {writable && <button type="button" className="mt-1 hidden items-center gap-1 text-xs text-destructive group-hover:flex group-focus-within:flex" onClick={() => setRemoving(item)}><Trash2 className="size-3" />Hapus</button>}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>

      {form && branchId !== null && <SessionForm session={form.session} branchId={branchId} weekdays={data?.weekdays ?? []} preset={{ weekday: form.weekday, teacherId: teacher === ALL ? undefined : Number(teacher) }} onClose={() => setForm(null)} />}
      {days && data && <LessonDays weekdays={data.weekdays} onClose={() => setDays(false)} />}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title="Hapus sesi ini?"
        description={removing ? `${WEEKDAY_NAMES[removing.weekday]} ${clock(removing.startMin)}–${clock(removing.endMin)}, ${removing.teacherName}.` : undefined}
        onConfirm={async () => { await request(`/api/bimbel/sessions/${removing!.id}`, 'DELETE'); toast.success('Sesi dihapus.') }} />
    </div>
  )
}
