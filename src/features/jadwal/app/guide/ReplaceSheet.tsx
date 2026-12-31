/** @jsxImportSource react */
// Another teacher takes over the lessons of this one, all or those of chosen classes.
import { useState } from 'react'
import { toast } from 'sonner'
import { FormSheet } from '@/ui/FormSheet'
import { Input } from '@/ui/components/input'
import type { FullTeacher } from '../../contract'
import { Check, Chips, Field, SELECT } from '../bits'
import { useSchool } from '../school'

export function ReplaceSheet({ teacher, onClose }: { teacher: FullTeacher; onClose: () => void }) {
  const { state, save, saving } = useSchool(), lessons = state.lessons.filter(lesson => lesson.teachers.includes(teacher.id)), own = state.classes.filter(({ id }) => lessons.some(lesson => lesson.classes.includes(id)))
  const [to, setTo] = useState(0), [name, setName] = useState(''), [all, setAll] = useState(true), [classes, setClasses] = useState(own.map(({ id }) => id))
  const count = lessons.filter(lesson => all || lesson.classes.some(id => classes.includes(id))).length
  async function submit() {
    const answer = await save('replaceTeacher', { from: teacher.id, to: to || null, name, classes: all ? null : classes })
    if (answer) { toast.success(`Diganti di ${answer.result.lessons} pelajaran.`); onClose() }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={`Ganti ${teacher.name}`} description="Guru ini tetap ada di daftar, tanpa pelajaran yang dipindahkan." dirty={!!to || !!name || !all} busy={saving || !count} submitLabel={`Ganti di ${count} pelajaran`} onSubmit={() => void submit()}>
    <Field label="Digantikan oleh">{id => <select id={id} className={`${SELECT} w-full`} value={to} onChange={event => setTo(Number(event.target.value))}><option value={0}>Guru baru</option>{state.teachers.filter(({ id }) => id !== teacher.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>
    {!to && <Field label="Nama guru baru">{id => <Input id={id} maxLength={100} placeholder="Contoh: Sari Utami" value={name} onChange={event => setName(event.target.value)} />}</Field>}
    {own.length ? <><Check label={`Semua kelasnya (${own.length})`} checked={all} onChange={event => setAll(event.target.checked)} />{!all && <Field group label="Kelas yang diganti">{() => <Chips items={own} value={classes} onChange={setClasses} />}</Field>}</> : <p className="text-sm text-muted-foreground">Guru ini belum mengajar pelajaran mana pun.</p>}
  </FormSheet>
}
