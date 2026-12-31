/** @jsxImportSource react */
// One subject: who teaches it, its rooms, its unavailable times, and the fixed times of its lessons.
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormSheet } from '@/ui/FormSheet'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { LIMITS, type FullSubject, type State, type Teaching } from '../../contract'
import { bellOfClass, byId, marksOf, orderOf, periodsOf } from '../../data'
import { DAY_NAMES, type FixedTime } from '../../rules'
import { COLORS, Check, Chips, Field, SELECT } from '../bits'
import { useSchool } from '../school'
import { TimesGrid } from './TimesGrid'

export const TEACHING: Record<Teaching, string> = { teacher: 'Guru mapel', class_teacher: 'Guru kelas', none: 'Tanpa guru' }

/** A day and a period to choose from, as they are in the patterns of these classes. */
export function TimeFields({ value, classes, label, onChange }: { value: FixedTime | null; classes: number[]; label: string; onChange: (value: FixedTime | null) => void }) {
  const { state } = useSchool(), used = state.classes.filter(({ id }) => classes.includes(id)).map(item => bellOfClass(state, item)), bells = used.length ? used : state.bells
  const most = (day: number) => Math.max(0, ...bells.map(bell => periodsOf(bell, day).length))
  const days = orderOf(state).filter(most)
  return <><select className={SELECT} aria-label={`Hari ${label}`} value={value?.day ?? ''} onChange={event => { const day = Number(event.target.value); onChange(day ? { day, period: Math.min(value?.period ?? 1, most(day)) } : null) }}><option value="">Bebas</option>{days.map(day => <option key={day} value={day}>{DAY_NAMES[day]}</option>)}</select>
    {value && <select className={SELECT} aria-label={`Jam ${label}`} value={value.period} onChange={event => onChange({ day: value.day, period: Number(event.target.value) })}>{Array.from({ length: most(value.day) }, (_, i) => <option key={i} value={i + 1}>Jam ke-{i + 1}</option>)}</select>}</>
}

/** The fixed times as they are now: those of the first lesson that has any, for the classes that have some. */
function fixedOf(state: State, id: number) {
  const lessons = state.lessons.filter(lesson => lesson.subject === id && lesson.fixed.some(Boolean)), classes = [...new Set(lessons.flatMap(lesson => lesson.classes))]
  return { times: lessons[0]?.fixed ?? [], classes: lessons.length ? classes : state.classes.map(item => item.id), together: (lessons[0]?.classes.length ?? 0) > 1 }
}

export function SubjectSheet({ subject, onClose }: { subject: FullSubject; onClose: () => void }) {
  const { state, save, saving } = useSchool()
  const start = { name: subject.name, code: subject.code, color: subject.color, teaching: subject.teaching, rooms: subject.rooms, ...fixedOf(state, subject.id), marks: marksOf(state, 'subject', subject.id) }
  const [first] = useState(start), [form, setForm] = useState(start), set = (more: Partial<typeof start>) => setForm(now => ({ ...now, ...more }))
  const differs = (...keys: (keyof typeof start)[]) => keys.some(key => JSON.stringify(form[key]) !== JSON.stringify(first[key]))
  const timesChanged = differs('times') || (form.times.some(Boolean) && differs('classes', 'together'))
  const setTime = (i: number, time: FixedTime | null) => set({ times: form.times.map((item, j) => (i === j ? time : item)) })
  async function submit() {
    if (timesChanged && form.times.some(Boolean) && !form.classes.length) return toast.error('Pilih paling sedikit satu kelas.')
    const { name, code, color, teaching, rooms, times, classes, together, marks } = form
    if (differs('marks') && !await save('setTimes', { kind: 'subject', id: subject.id, marks })) return
    if (await save('saveSubject', { id: subject.id, name, code, color, teaching, rooms, fixed: timesChanged ? { times, classes, together } : null }, 'Mapel disimpan.')) onClose()
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={subject.name} dirty={differs('name', 'code', 'color', 'teaching', 'rooms', 'marks') || timesChanged} busy={saving} onSubmit={() => void submit()}>
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]"><Field label="Nama mapel">{id => <Input id={id} maxLength={100} value={form.name} onChange={event => set({ name: event.target.value })} />}</Field>
      <Field label="Kode">{id => <Input id={id} maxLength={12} value={form.code} onChange={event => set({ code: event.target.value })} />}</Field></div>
    <Field group label="Warna">{() => <div className="flex flex-wrap gap-1.5">{COLORS.map((color, i) => <button key={color} type="button" aria-label={`Warna ${i + 1}`} aria-pressed={form.color === i} className="size-8 rounded-md ring-offset-2 ring-offset-background aria-pressed:ring-2 aria-pressed:ring-foreground" style={{ background: color }} onClick={() => set({ color: i })} />)}</div>}</Field>
    <Field label="Yang mengajar" hint={{ teacher: 'Guru yang mengajar mapel ini, dipilih di langkah Guru.', class_teacher: 'Guru kelas mengajar di kelasnya sendiri, seperti di SD.', none: 'Untuk kegiatan seperti upacara.' }[form.teaching]}>{id => <select id={id} className={`${SELECT} w-full`} value={form.teaching} onChange={event => set({ teaching: event.target.value as Teaching })}>{Object.entries(TEACHING).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
    {state.rooms.length > 0 && <Field group label="Ruang khusus" hint="Kosongkan bila belajar di kelasnya sendiri. Dengan beberapa ruang, aplikasi memilih salah satu.">{() => <Chips items={state.rooms} value={form.rooms} onChange={rooms => { if (rooms.length <= 10) set({ rooms }) }} />}</Field>}
    <section className="space-y-3 border-t pt-4" aria-label="Waktu tetap"><div><h3 className="text-sm font-medium">Waktu tetap</h3><p className="text-xs text-muted-foreground">Misalnya upacara hari Senin jam ke-1 untuk semua kelas.</p></div>
      {form.times.map((time, i) => <div key={i} className="flex flex-wrap items-center gap-2 text-sm"><span className="w-24 text-muted-foreground">Pertemuan {i + 1}</span><TimeFields label={`pertemuan ${i + 1}`} value={time} classes={form.classes} onChange={value => setTime(i, value)} />
        {i === form.times.length - 1 && <Button type="button" variant="ghost" size="icon-sm" aria-label={`Hapus waktu tetap pertemuan ${i + 1}`} onClick={() => set({ times: form.times.slice(0, -1) })}><X /></Button>}</div>)}
      {form.times.length < LIMITS.blocks && <Button type="button" variant="outline" size="sm" onClick={() => set({ times: [...form.times, { day: orderOf(state).find(day => state.bells.some(bell => periodsOf(bell, day).length)) ?? 1, period: 1 }] })}><Plus />{form.times.length ? 'Pertemuan lain' : 'Tetapkan waktu'}</Button>}
      {form.times.some(Boolean) && <><Field group label="Untuk kelas">{() => <Chips items={state.classes} value={form.classes} onChange={classes => set({ classes })} />}</Field>
        <Check label="Semua kelas ini bersama" hint="Satu pelajaran untuk semuanya, bukan satu per kelas." checked={form.together} onChange={event => set({ together: event.target.checked })} /></>}</section>
    <Field group label="Waktu kosong" className="border-t pt-4" hint="Jam yang tidak cocok untuk mapel ini, misalnya olahraga di siang hari.">{() => <TimesGrid marks={form.marks} bells={state.bells} onChange={change => setForm(now => ({ ...now, marks: change(now.marks) }))} />}</Field>
  </FormSheet>
}
