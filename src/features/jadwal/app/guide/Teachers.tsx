/** @jsxImportSource react */
// Step 4: teachers with their subjects, load, and unavailable times; and whether there are enough of them.
import { useState } from 'react'
import { ChevronDown, FileSpreadsheet, Plus, Repeat } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { LIMITS, type FullTeacher, type Input as Wanted, type State } from '../../contract'
import { byId, loadOf, marksOf, openDays, periodsOf, readTeachers, taught } from '../../data'
import { DAY_NAMES } from '../../rules'
import { markAt } from '../../times'
import { CARD, Chips, Field, SaveInput, SaveNumber, SaveSelect, Title } from '../bits'
import { Import } from '../import/Import'
import { useSchool } from '../school'
import { ReplaceSheet } from './ReplaceSheet'
import { TimesGrid } from './TimesGrid'

export function Teachers() {
  const { state } = useSchool(), { teachers, subjects, classes } = state, [opened, setOpened] = useState<number | null>(null), [importing, setImporting] = useState(false)
  return <>
    <Title text="Guru" hint="Tulis nama guru beserta mapelnya, lalu atur jam yang tidak bisa atau guru pengganti bila perlu."><Button variant="outline" onClick={() => setImporting(true)}><FileSpreadsheet />Impor</Button></Title>
    <AddTeachers />
    {subjects.some(({ teaching }) => teaching === 'class_teacher') && classes.length > 0 && <ClassTeachers />}
    <Needs />
    {teachers.length > 0 && <section className="space-y-2" aria-label="Daftar guru"><h3 className="font-semibold">Daftar guru</h3><ul className={`${CARD} divide-y`}>{teachers.map(teacher => <li key={teacher.id}>
      <button type="button" aria-expanded={opened === teacher.id} className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2.5 text-left hover:bg-muted/50" onClick={() => setOpened(opened === teacher.id ? null : teacher.id)}>
        <span className="min-w-36 flex-1 font-medium">{teacher.name} <span className="font-normal text-muted-foreground">{teacher.code}</span></span><span className="text-sm text-muted-foreground">{teacher.subjects.length ? teacher.subjects.map(id => byId(subjects, id)?.name).filter(Boolean).join(', ') : classes.some(item => item.teacher === teacher.id) ? 'Guru kelas' : <span className="text-warning">Pilih mapelnya</span>}{daysOff(state, teacher.id)}</span>
        <ChevronDown className={cn('size-4 text-muted-foreground', opened === teacher.id && 'rotate-180')} /></button>
      {opened === teacher.id && <TeacherForm teacher={teacher} onGone={() => setOpened(null)} />}</li>)}</ul></section>}
    <Import kind="teachers" open={importing} onClose={() => setImporting(false)} />
  </>
}

/** The days a teacher cannot come, for the list. */
function daysOff(state: State, id: number) {
  const marks = marksOf(state, 'teacher', id).filter(({ mark }) => mark === 'no'), full: string[] = []
  let part = false
  for (const day of openDays(state)) {
    const off = state.bells.flatMap(bell => periodsOf(bell, day)).map(({ start, end }) => markAt(marks, { day, start, end }) === 'no')
    if (off.every(Boolean)) full.push(DAY_NAMES[day]!); else if (off.some(Boolean)) part = true
  }
  return `${full.length ? ` · tidak bisa ${full.join(', ')}` : ''}${part ? ' · sebagian jam tidak bisa' : ''}`
}

function AddTeachers() {
  const { state, save } = useSchool(), [text, setText] = useState(''), rows = readTeachers(text, state), old = rows.filter(({ exists }) => exists).length
  return <form className={`${CARD} space-y-3 p-4`} onSubmit={event => { event.preventDefault(); void save('addTeachers', { rows: rows.map(({ name, subjects }) => ({ name, subjects })) }, `${rows.length} guru disimpan.`).then(done => { if (done) setText('') }) }}>
    <Field label="Tambah guru" hint="Satu baris satu guru. Bisa juga ditempel dari Excel: kolom nama, lalu kolom mapel.">{id => <Textarea id={id} rows={3} placeholder={'Agus Salim - Matematika, IPA\nRina Wati - B. Inggris'} value={text} onChange={event => setText(event.target.value)} />}</Field>
    {rows.length > 0 && <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm" aria-live="polite"><p className="font-medium">{rows.length - old} guru baru{old > 0 && `, ${old} sudah ada`}</p><ul className="max-h-60 space-y-1 overflow-y-auto">{rows.map(({ name, subjects, unknown, exists }) => <li key={name} className="flex flex-wrap items-center gap-x-2"><b className="font-medium">{name}</b>{exists && <span className="text-muted-foreground">(sudah ada)</span>}<span className="text-muted-foreground">{subjects.map(id => byId(state.subjects, id)!.name).join(', ')}</span>{unknown.length > 0 && <span className="text-warning">Mapel tidak dikenal: {unknown.join(', ')}</span>}</li>)}</ul></div>}
    <Button disabled={!rows.length || rows.length > LIMITS.teachers}><Plus />{rows.length ? `Simpan ${rows.length} guru` : 'Simpan guru'}</Button></form>
}

function ClassTeachers() {
  const { state, save } = useSchool()
  return <section className="space-y-2" aria-label="Guru kelas"><h3 className="font-semibold">Guru kelas</h3><div className={`${CARD} grid gap-x-6 gap-y-2.5 p-3 sm:grid-cols-2`}>{state.classes.map(item => <label key={item.id} className="flex items-center justify-between gap-2 text-sm"><span className="font-medium">{item.name}</span>
    <SaveSelect className="w-44" aria-label={`Guru kelas ${item.name}`} value={item.teacher ?? ''} onSave={teacher => save('setClassTeacher', { id: item.id, teacher: Number(teacher) || null })}><option value="">Belum dipilih</option>{state.teachers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</SaveSelect></label>)}</div></section>
}

/** Hours against teachers, per subject. */
function Needs() {
  const { state } = useSchool(), { load } = state.about
  const rows = state.subjects.filter(({ teaching }) => teaching === 'teacher').map(subject => ({ subject, hours: taught(state, subject.id), who: state.teachers.filter(({ subjects }) => subjects.includes(subject.id)) })).filter(({ hours }) => hours)
  if (!rows.length) return null
  return <section className="space-y-2" aria-label="Kebutuhan per mapel"><h3 className="font-semibold">Kebutuhan per mapel</h3><div className={`${CARD} overflow-x-auto`}><table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr className="border-b">{['Mapel', 'Jam', 'Butuh', 'Ada', 'Keadaan'].map((head, i) => <th key={head} className={cn('p-2 font-medium', i === 0 ? 'pl-3 text-left' : i === 4 ? 'w-full pl-4 text-left' : 'text-right')}>{head}</th>)}</tr></thead>
    <tbody className="divide-y">{rows.map(({ subject, hours, who }) => {
      // A teacher with a load of their own counts for that.
      const there = who.length, over = hours - who.reduce((sum, teacher) => sum + loadOf(state, teacher), 0), lack = Math.max(0, Math.ceil(over / load)), need = lack ? there + lack : Math.min(there, Math.ceil(hours / load))
      return <tr key={subject.id}><th scope="row" className="p-2 pl-3 text-left font-medium whitespace-nowrap">{subject.name}</th><td className="p-2 text-right tabular-nums">{hours}</td><td className="p-2 text-right whitespace-nowrap tabular-nums">{need} guru</td><td className="p-2 text-right tabular-nums">{there}</td>
        <td className={cn('p-2 pl-4', !there ? 'text-destructive' : lack > 0 ? 'text-warning' : 'text-muted-foreground')}>{!there ? 'Belum ada guru' : lack > 0 ? `Kurang ${lack} guru, ${over} jam belum tertampung` : 'Cukup'}</td></tr> })}</tbody></table></div>
    <p className="text-sm text-muted-foreground">Dihitung {load} jam per guru. Satu guru bisa mengajar beberapa mapel, jadi jumlah seluruh guru bisa lebih sedikit dari jumlah kolom Butuh.</p></section>
}

function TeacherForm({ teacher, onGone }: { teacher: FullTeacher; onGone: () => void }) {
  const { state, save } = useSchool(), [replacing, setReplacing] = useState(false), { id } = teacher
  const set = (more: Partial<Wanted<'saveTeacher'>>) => save('saveTeacher', now => { const { name, code, load, maxPerDay, subjects } = byId(now.teachers, id)!; return { id, name, code, load, maxPerDay, subjects, ...more } })
  const own = state.subjects.filter(({ teaching }) => teaching === 'teacher')
  return <div className="space-y-4 border-t bg-muted/30 p-3">
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem]"><Field label="Nama" className="col-span-2 sm:col-span-1">{field => <SaveInput id={field} className="bg-background" maxLength={100} value={teacher.name} onSave={name => set({ name })} />}</Field>
      <Field label="Kode">{field => <SaveInput id={field} className="bg-background" maxLength={12} value={teacher.code} onSave={code => set({ code: code.trim() })} />}</Field>
      <Field label="Beban" hint="Jam seminggu">{field => <SaveNumber id={field} empty className="bg-background" min={1} max={60} placeholder={String(state.about.load)} value={teacher.load} onSave={load => set({ load })} />}</Field>
      <Field label="Paling banyak" hint="Jam sehari">{field => <SaveNumber id={field} empty className="bg-background" min={1} max={16} placeholder="Bebas" value={teacher.maxPerDay} onSave={maxPerDay => set({ maxPerDay })} />}</Field></div>
    <Field group label="Mapel yang diajar">{() => own.length ? <Chips items={own} value={teacher.subjects} onChange={subjects => void set({ subjects })} /> : <p className="text-sm text-muted-foreground">Belum ada mapel.</p>}</Field>
    <Field group label="Tidak bisa mengajar">{() => <TimesGrid marks={marksOf(state, 'teacher', id)} bells={state.bells} onChange={change => save('setTimes', now => ({ kind: 'teacher', id, marks: change(marksOf(now, 'teacher', id)) }))} />}</Field>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><Button variant="outline" size="sm" onClick={() => setReplacing(true)}><Repeat />Ganti guru</Button><Button variant="ghost" size="sm" className="text-destructive" onClick={() => void save('deleteTeacher', { id }, 'Guru dihapus.').then(done => { if (done) onGone() })}>Hapus guru</Button></div>
    {replacing && <ReplaceSheet teacher={teacher} onClose={() => setReplacing(false)} />}
  </div>
}
