/** @jsxImportSource react */
// Step 5: who teaches which class, the hours of each teacher, and the lessons that a table cannot show.
import { useMemo, useState } from 'react'
import { FileSpreadsheet, Plus, WandSparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import type { FullClass, FullLesson, FullSubject, State } from '../../contract'
import { byId, hoursOf, lessonsOf, loadOf, missing, reasonsLeft, shortNames, teacherFree, teacherHours } from '../../data'
import { CARD, Empty, SaveSelect, Title } from '../bits'
import { Import } from '../import/Import'
import { useSchool } from '../school'
import { LessonSheet } from './LessonSheet'
import { useStep } from './steps'

const namesOf = (list: { id: number; name: string }[], ids: number[]) => ids.map(id => byId(list, id)?.name).filter(Boolean).join(' + ')
export const lessonName = (state: State, lesson: FullLesson) => `${byId(state.subjects, lesson.subject)?.name} ${namesOf(state.classes, lesson.classes)}`

export function Duties() {
  const { state, save, saving } = useSchool(), { subjects, classes, teachers, lessons } = state, [, go] = useStep()
  const [opened, setOpened] = useState<FullLesson | 'new' | null>(null), [importing, setImporting] = useState(false), [shared, setShared] = useState(false)
  const short = useMemo(() => shortNames(teachers), [teachers])
  const hours = useMemo(() => new Map(teachers.map(({ id }) => [id, { taught: teacherHours(state, id), free: teacherFree(state, id) }])), [state, teachers])
  const used = subjects.filter(({ id, teaching }) => teaching !== 'none' && lessons.some(lesson => lesson.subject === id)), left = missing(state).length
  const sheets = <>{opened && <LessonSheet lesson={opened === 'new' ? null : opened} onClose={() => setOpened(null)} />}<Import kind="lessons" open={importing} onClose={() => setImporting(false)} /></>
  if (!used.length) return <><Title text="Pembagian tugas" hint="Siapa mengajar di kelas mana." /><Empty action={<Button variant="outline" onClick={() => go('mapel')}>Isi mapel</Button>}>Isi mapel dan jamnya dulu.</Empty></>
  const special = lessons.filter(lesson => lesson.classes.length > 1 || lesson.teachers.length > 1 || lesson.allRooms)
  async function shareOut() {
    const answer = await save('share', {})
    if (!answer) return
    setShared(true)
    if (answer.result.left) toast.warning(`${answer.result.left} pelajaran belum terbagi.`); else toast.success('Semua pelajaran sudah punya guru.')
  }
  const cell = (item: FullClass, subject: FullSubject) => {
    const own = lessonsOf(lessons, subject.id, item.id), [lesson] = own
    if (!lesson) return <td key={subject.id} className="bg-muted/40" />
    if (own.length > 1 || lesson.classes.length > 1 || lesson.teachers.length > 1) return <td key={subject.id} className="space-y-1 p-1">{own.map(one => <button key={one.id} type="button" title="Ubah pelajaran khusus" className={cn('block min-h-9 w-full min-w-24 rounded-md border border-dashed px-1.5 text-xs hover:bg-accent', !one.teachers.length && 'border-warning text-warning')} onClick={() => setOpened(one)}>{one.teachers.map(id => short.get(id)).join(' + ') || 'pilih'}{one.classes.length > 1 && ' (gabungan)'}</button>)}</td>
    const [teacher] = lesson.teachers, info = teacher ? hours.get(teacher) : null
    const able = teachers.filter(({ id, subjects }) => id === teacher || (subject.teaching === 'class_teacher' ? id === item.teacher : subjects.includes(subject.id)))
    return <td key={subject.id} className="p-1"><SaveSelect className={cn('w-full min-w-24 px-1 text-xs', !teacher ? 'border-warning text-warning' : info && info.taught > info.free && 'border-destructive text-destructive')} aria-label={`Guru ${subject.name} ${item.name}`} title={byId(teachers, teacher ?? null)?.name ?? 'Belum ada guru'} value={teacher ?? ''} onSave={value => save('setLessonTeacher', { id: lesson.id, teacher: Number(value) || null })}>
      <option value="">pilih</option>{able.map(({ id }) => <option key={id} value={id}>{short.get(id)}</option>)}</SaveSelect></td>
  }
  return <>
    <Title text="Pembagian tugas" hint={left ? `${left} pelajaran belum punya guru. Aplikasi bisa membaginya dulu, lalu ubah yang kurang cocok.` : 'Semua pelajaran sudah punya guru. Ubah langsung di tabel bila perlu.'}><Button variant="outline" onClick={() => setImporting(true)}><FileSpreadsheet />Impor</Button><Button variant={left ? 'default' : 'outline'} disabled={!left || saving} onClick={() => void shareOut()}><WandSparkles />Bagikan otomatis</Button></Title>
    {shared && left > 0 && <p role="status" className={`${CARD} border-warning p-3 text-sm`}>{left} pelajaran belum terbagi: {reasonsLeft(state)}.</p>}
    <div className={`${CARD} overflow-x-auto`}><table className="w-full text-sm"><thead><tr className="border-b"><th className="sticky left-0 z-[1] bg-card p-2 pl-3 text-left font-medium text-muted-foreground">Kelas</th>{used.map(({ id, name, code }) => <th key={id} title={name} className="p-1.5 text-center text-xs font-medium">{name.length > 12 ? code : name}</th>)}</tr></thead>
      <tbody>{classes.map(item => <tr key={item.id} className="border-b last:border-0"><th scope="row" className="sticky left-0 z-[1] bg-card p-2 pl-3 text-left font-medium whitespace-nowrap">{item.name}</th>{used.map(subject => cell(item, subject))}</tr>)}</tbody></table></div>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-2" aria-label="Jam mengajar tiap guru"><h3 className="font-semibold">Jam mengajar tiap guru</h3>{teachers.length ? <ul className={`${CARD} divide-y text-sm`}>{teachers.map(teacher => {
        const { taught, free } = hours.get(teacher.id)!, load = loadOf(state, teacher), bad = taught > free, high = taught > load, own = lessons.filter(lesson => lesson.teachers.includes(teacher.id))
        return <li key={teacher.id}><details><summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2 px-3 py-2 hover:bg-muted/50" title={`Bisa mengajar ${free} jam seminggu, beban ${load} jam`}><span className="truncate">{teacher.name}</span><span className="h-1.5 overflow-hidden rounded-full bg-muted"><span className={cn('block h-full', bad ? 'bg-destructive' : high ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(100, taught / Math.max(1, Math.min(free, load)) * 100)}%` }} /></span>
          <span className={cn('min-w-20 text-right tabular-nums', bad ? 'text-destructive' : high ? 'text-warning' : 'text-muted-foreground')}>{taught} jam{bad ? `, bisa ${free}` : high ? `, beban ${load}` : ''}</span></summary>
          <ul className="space-y-1 px-3 pb-3 text-muted-foreground">{own.map(lesson => <li key={lesson.id}><button type="button" className="text-left hover:text-foreground hover:underline" onClick={() => setOpened(lesson)}>{lessonName(state, lesson)}, {hoursOf(lesson)} jam</button></li>)}{!own.length && <li>Belum mengajar.</li>}</ul></details></li> })}</ul> : <p className="text-sm text-muted-foreground">Belum ada guru. <button type="button" className="font-medium text-primary underline" onClick={() => go('guru')}>Isi guru</button></p>}</section>
      <section className="space-y-2" aria-label="Pelajaran khusus"><h3 className="font-semibold">Pelajaran khusus</h3><div className={`${CARD} space-y-3 p-3 text-sm`}>{special.length ? <ul className="space-y-1">{special.map(lesson => <li key={lesson.id}><button type="button" className="text-left hover:underline" onClick={() => setOpened(lesson)}><b className="font-medium">{lessonName(state, lesson)}</b>, {namesOf(teachers, lesson.teachers) || 'tanpa guru'}{lesson.allRooms && ' · semua ruang'}</button></li>)}</ul> : <p className="text-muted-foreground">Kelas yang digabung, mapel pilihan, atau pelajaran dengan dua guru atau lebih seperti halaqah.</p>}
        <Button variant="outline" size="sm" onClick={() => setOpened('new')}><Plus />Tambah pelajaran khusus</Button></div></section></div>
    {sheets}
  </>
}
