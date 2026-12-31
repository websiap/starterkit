/** @jsxImportSource react */
// One lesson, for what the tables cannot show: classes together, several teachers, rooms of its own, fixed times.
import { useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormSheet } from '@/ui/FormSheet'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import type { FullLesson } from '../../contract'
import { byId, hoursOf, parseSplit, splitOptions, splitWords, teacherFree, teacherHours } from '../../data'
import type { FixedTime } from '../../rules'
import { Check, Chip, Chips, Field, SELECT } from '../bits'
import { useSchool } from '../school'
import { TimeFields } from './SubjectSheet'

const NEW = { subject: 0, classes: [], teachers: [], rooms: [], blocks: [2], acrossBreak: false, allRooms: false, fixed: [], note: '' } satisfies Omit<FullLesson, 'id'> as Omit<FullLesson, 'id'>

export function LessonSheet({ lesson, onClose }: { lesson: FullLesson | null; onClose: () => void }) {
  const { state, save, saving } = useSchool(), { classes, teachers, rooms, subjects } = state
  const [first] = useState<Omit<FullLesson, 'id'>>(lesson ?? NEW), [form, setForm] = useState(first), [together, setTogether] = useState(false), [split, setSplit] = useState(first.blocks.join('+'))
  const set = (more: Partial<typeof first>) => setForm(now => ({ ...now, ...more })), hours = hoursOf(form), n = form.classes.length
  const setBlocks = (blocks: number[]) => { set({ blocks }); setSplit(blocks.join('+')) }
  const setFixed = (i: number, time: FixedTime | null) => set({ fixed: form.blocks.map((_, j) => (i === j ? time : form.fixed[j] ?? null)) })
  const twins = lesson ? [] : classes.filter(({ id }) => form.classes.includes(id) && state.lessons.some(item => item.subject === form.subject && item.classes.includes(id)))
  async function submit() {
    if (!form.subject) return toast.error('Pilih mapel.')
    if (!n) return toast.error('Pilih paling sedikit satu kelas.')
    let blocks: number[]
    try { blocks = parseSplit(split) } catch (error) { return toast.error((error as Error).message) }
    if (await save('saveLesson', { id: lesson?.id ?? null, ...form, blocks, fixed: form.fixed.slice(0, blocks.length), together: !!lesson || together }, 'Pelajaran disimpan.')) onClose()
  }
  const pickSubject = (id: number) => set({ subject: id, ...(lesson ? {} : { rooms: byId(subjects, id)?.rooms ?? [] }) })
  const addTeacher = () => { const next = teachers.find(({ id, subjects }) => subjects.includes(form.subject) && !form.teachers.includes(id)) ?? teachers.find(({ id }) => !form.teachers.includes(id)); if (next) set({ teachers: [...form.teachers, next.id] }) }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={lesson ? 'Ubah pelajaran' : 'Tambah pelajaran'} dirty={JSON.stringify(form) !== JSON.stringify(first) || split !== first.blocks.join('+')} busy={saving} onSubmit={() => void submit()}
    footer={lesson && <Button type="button" variant="ghost" className="text-destructive" disabled={saving} onClick={() => void save('deleteLesson', { id: lesson.id }, 'Pelajaran dihapus.').then(done => { if (done) onClose() })}>Hapus</Button>}>
    <Field label="Mapel">{id => <select id={id} className={`${SELECT} w-full`} value={form.subject} onChange={event => pickSubject(Number(event.target.value))}><option value={0} disabled>Pilih mapel</option>{subjects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>
    <Field group label="Kelas">{() => <Chips items={classes} value={form.classes} onChange={value => { if (value.length <= 20 || !together) set({ classes: value }) }} />}</Field>
    {n > 1 && !lesson && <fieldset className="space-y-2 rounded-lg border p-3"><legend className="px-1 text-sm font-medium">Kelas belajar</legend>{([[false, 'Sendiri-sendiri', `${n} pelajaran, satu per kelas`], [true, 'Digabung pada jam yang sama', `1 pelajaran untuk ${n} kelas sekaligus`]] as const).map(([value, label, hint]) => <label key={label} className="flex items-start gap-2 text-sm"><input type="radio" name="together" className="mt-1 accent-primary" checked={together === value} onChange={() => setTogether(value)} /><span><span className="block font-medium">{label}</span><span className="text-muted-foreground">{hint}</span></span></label>)}</fieldset>}
    {n > 1 && lesson && <p className="text-sm text-muted-foreground">1 pelajaran untuk {n} kelas sekaligus.</p>}
    {twins.length > 0 && <p className="text-sm text-warning">{twins.map(({ name }) => name).join(', ')} sudah punya pelajaran {byId(subjects, form.subject)?.name}. Yang ini menjadi tambahan.</p>}
    <Field group label="Guru" hint="Boleh dikosongkan bila tanpa guru atau belum dibagi.">{() => <div className="space-y-2">{form.teachers.map((teacher, i) => <div key={teacher} className="flex gap-2"><select className={`${SELECT} w-full`} aria-label={`Guru ${i + 1}`} value={teacher} onChange={event => set({ teachers: form.teachers.map((id, j) => (i === j ? Number(event.target.value) : id)) })}>{teachers.filter(({ id }) => id === teacher || !form.teachers.includes(id)).map(({ id, name }) => <option key={id} value={id}>{name} ({teacherHours(state, id)}/{teacherFree(state, id)} jam)</option>)}</select>
      <Button type="button" variant="ghost" size="icon" aria-label={`Hapus guru ${i + 1}`} onClick={() => set({ teachers: form.teachers.filter(id => id !== teacher) })}><X /></Button></div>)}
      {form.teachers.length < Math.min(10, teachers.length) && <Button type="button" variant="outline" size="sm" onClick={addTeacher}><Plus />{form.teachers.length ? 'Guru lain yang ikut mengajar' : 'Pilih guru'}</Button>}</div>}</Field>
    <Field group label="Jam seminggu" hint={`${splitWords(form.blocks)}${form.blocks.length > 1 ? ', di hari yang berbeda' : ''}.`}>{() => <div className="space-y-2">
      <div className="flex items-center gap-2">{([[-1, 'Kurangi jam', Minus], [1, 'Tambah jam', Plus]] as const).map(([step, label, Icon], i) => <span key={label} className={i ? 'order-3' : ''}><Button type="button" variant="outline" size="icon" aria-label={label} disabled={!splitOptions(hours + step).length} onClick={() => setBlocks(splitOptions(hours + step)[0]!)}><Icon /></Button></span>)}<span className="order-2 w-16 text-center text-sm font-medium tabular-nums">{hours} jam</span></div>
      <div className="flex flex-wrap items-center gap-1.5">{splitOptions(hours).map(blocks => { const text = blocks.join('+'); return <Chip key={text} on={split === text} title={splitWords(blocks)} className="tabular-nums" onClick={() => setBlocks(blocks)}>{text}</Chip> })}<Input className="w-28 tabular-nums" aria-label="Tulis pembagian sendiri" value={split} onChange={event => setSplit(event.target.value)} onBlur={() => { try { setBlocks(parseSplit(split)) } catch (error) { toast.error((error as Error).message) } }} /></div></div>}</Field>
    {rooms.length > 0 && <Field group label="Ruang" hint={!form.rooms.length ? 'Kosongkan bila belajar di kelasnya sendiri.' : form.rooms.length > 1 && !form.allRooms ? 'Aplikasi memilih salah satu untuk setiap pertemuan.' : undefined}>{() => <Chips items={rooms} value={form.rooms} onChange={value => { if (value.length <= 10) set({ rooms: value, allRooms: form.allRooms && value.length > 1 }) }} />}</Field>}
    {form.rooms.length > 1 && <Check label="Memakai semua ruang" hint="Untuk mapel pilihan yang memecah kelas ke beberapa ruang pada jam yang sama." checked={form.allRooms} onChange={event => set({ allRooms: event.target.checked })} />}
    <Field group label="Waktu tetap (opsional)">{() => <div className="space-y-2">{form.blocks.map((length, i) => <div key={i} className="flex flex-wrap items-center gap-2 text-sm"><span className="w-36 text-muted-foreground">Pertemuan {i + 1} ({length} jam)</span><TimeFields label={`pertemuan ${i + 1}`} classes={form.classes} value={form.fixed[i] ?? null} onChange={time => setFixed(i, time)} /></div>)}</div>}</Field>
    <Check label="Satu pertemuan boleh terpotong istirahat" checked={form.acrossBreak} onChange={event => set({ acrossBreak: event.target.checked })} />
    <Field label="Catatan">{id => <Input id={id} maxLength={200} value={form.note} onChange={event => set({ note: event.target.value })} />}</Field>
  </FormSheet>
}
