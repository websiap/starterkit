/** @jsxImportSource react */
// Locks or opens all lessons of a class, a teacher, or a day at once.
import { useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { openDays } from '../../data'
import { DAY_NAMES, type Timetable } from '../../rules'
import { Field, SELECT } from '../bits'
import { useSchool } from '../school'
import type { Label } from './labels'

export function LockDialog({ timetable, labels, onClose, onLock }: { timetable: Timetable; labels: Label[]; onClose: () => void; onLock: (blocks: number[], locked: boolean) => void }) {
  const { state } = useSchool(), [klass, setKlass] = useState(0), [teacher, setTeacher] = useState(0), [day, setDay] = useState(0)
  const chosen = labels.flatMap((label, b) => { const spot = timetable.spotOf(b); return spot && (!klass || label.classIds.includes(klass)) && (!teacher || label.teacherIds.includes(teacher)) && (!day || spot.day === day) ? [b] : [] })
  const open = chosen.filter(b => !timetable.pinned[b]), locked = chosen.filter(b => timetable.pinned[b])
  const choose = (label: string, none: string, value: number, set: (id: number) => void, items: { id: number; name: string }[]) =>
    <Field label={label}>{id => <select id={id} className={`${SELECT} w-full`} value={value} onChange={event => set(Number(event.target.value))}><option value={0}>{none}</option>{items.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>
  return <Dialog open onOpenChange={next => { if (!next) onClose() }}><DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
    <DialogHeader><DialogTitle>Kunci banyak pelajaran</DialogTitle><DialogDescription>Pelajaran yang dikunci tidak bisa dipindah, dan tetap di tempatnya saat jadwal dibuat lagi dari draf ini.</DialogDescription></DialogHeader>
    {choose('Kelas', 'Semua kelas', klass, setKlass, state.classes)}{choose('Guru', 'Semua guru', teacher, setTeacher, state.teachers)}{choose('Hari', 'Semua hari', day, setDay, openDays(state).map(id => ({ id, name: DAY_NAMES[id]! })))}
    <p role="status" className="text-sm text-muted-foreground">{chosen.length} pertemuan, {locked.length} sudah dikunci.</p>
    <DialogFooter className="gap-2"><Button variant="outline" disabled={!locked.length} onClick={() => onLock(locked, false)}><LockOpen />Buka kunci</Button><Button disabled={!open.length} onClick={() => onLock(open, true)}><Lock />Kunci</Button></DialogFooter>
  </DialogContent></Dialog>
}
