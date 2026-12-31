/** @jsxImportSource react */
// Step 3: hours a week per subject and level (or class), how they are divided, and the special rooms.
import { Fragment, useState, type FormEvent } from 'react'
import { FileSpreadsheet, Plus, Settings2, X } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { cn } from '@/ui/utils'
import type { FullRoom, FullSubject, ImportKind, Input as Wanted, State } from '../../contract'
import { bellOfClass, byId, classHours, levelsOf, marksOf, parseSplit, splitOf, splitOptions, splitWords, weekOf } from '../../data'
import { DAY_NAMES } from '../../rules'
import { CARD, COLORS, Check, Empty, Field, SaveInput, SaveNumber, Title } from '../bits'
import { Import } from '../import/Import'
import { useSchool } from '../school'
import { SiteSelect } from './Classes'
import { SubjectSheet, TEACHING } from './SubjectSheet'
import { TimesGrid } from './TimesGrid'
import { useStep } from './steps'

const COMMON: [string, number][] = [['Matematika', 5], ['B. Indonesia', 5], ['B. Inggris', 4], ['IPA', 4], ['IPS', 4], ['PAI', 3], ['PPKn', 2], ['PJOK', 2], ['Seni Budaya', 2], ['Informatika', 2]]
type Cell = { subject: FullSubject; classes: number[]; of: string; text: string }
const total = (text: string) => text.split(/[+ ]/).reduce((sum, part) => sum + Number(part), 0)

/** Who teaches it, its rooms, and its fixed times, for the line under its name. */
function about(state: State, { id, teaching, rooms }: FullSubject) {
  const times = new Set(state.lessons.filter(({ subject }) => subject === id).flatMap(({ fixed }) => fixed.flatMap(time => (time ? [`${DAY_NAMES[time.day]} jam ${time.period}`] : []))))
  return [teaching !== 'teacher' && TEACHING[teaching], ...rooms.map(room => byId(state.rooms, room)?.name), [...times].slice(0, 2).join(', ')].filter(Boolean).join(' · ')
}

export function Subjects() {
  const { state, save } = useSchool(), { subjects, classes, lessons } = state, [, go] = useStep()
  const [expanded, setExpanded] = useState<string[]>([]), [split, setSplit] = useState<Cell | null>(null), [opened, setOpened] = useState<number | null>(null), [dropping, setDropping] = useState<FullSubject | null>(null)
  const [common, setCommon] = useState(false), [importing, setImporting] = useState<ImportKind | null>(null), [name, setName] = useState('')
  if (!classes.length) return <><Title text="Mapel" hint="Jam pelajaran tiap mapel, per tingkat." /><Empty action={<Button variant="outline" onClick={() => go('kelas')}>Isi kelas</Button>}>Isi kelas dulu, supaya jamnya bisa ditulis per tingkat.</Empty></>
  const columns = levelsOf(classes).flatMap(level => {
    const own = classes.filter(item => item.level === level), open = expanded.includes(level)
    return open ? own.map((item, i) => ({ key: `c${item.id}`, level, title: item.name, of: item.name, classes: [item], toggle: i === 0 ? 'Tutup' : null })) : [{ key: `l${level}`, level, title: level || 'Lain', of: `tingkat ${level}`, classes: own, toggle: own.length > 1 ? 'Per kelas' : null }]
  })
  const drop = (subject: FullSubject) => save('deleteSubject', { id: subject.id }, `${subject.name} dihapus.`), usedBy = (id: number) => lessons.filter(lesson => lesson.subject === id).length
  async function setHours(subject: FullSubject, ids: number[], hours: number | null) {
    const blocks = hours ? splitOptions(hours)[0] : []
    if (!blocks) return toast.error('Jam seminggu paling banyak 60.')
    await save('setHours', { subject: subject.id, classes: ids, blocks })
  }
  async function add(event: FormEvent) {
    event.preventDefault()
    if (await save('addSubjects', { items: [{ name, blocks: [] }] })) setName('')
  }
  const sticky = 'sticky left-0 z-[1] bg-card p-2 pl-3 text-left'
  return <>
    <Title text="Mapel" hint="Tulis jam seminggu untuk tiap tingkat. Klik nama mapel untuk mengatur guru, ruang, atau waktu tetap."><Button variant="outline" onClick={() => setImporting('subjects')}><FileSpreadsheet />Impor</Button></Title>
    {subjects.length ? <div className={`${CARD} overflow-x-auto`}><table className="w-full text-sm"><thead><tr className="border-b"><th className={cn(sticky, 'font-medium text-muted-foreground')}>Mapel</th>
      {columns.map(({ key, level, title, toggle }) => <th key={key} className="p-2 text-center align-top font-medium"><span className="block">{title}</span>{toggle && <button type="button" className="text-xs font-normal text-muted-foreground hover:text-foreground hover:underline" aria-label={`${toggle} ${level}`} onClick={() => setExpanded(expanded.includes(level) ? expanded.filter(item => item !== level) : [...expanded, level])}>{toggle}</button>}</th>)}<th /></tr></thead>
      <tbody>{subjects.map(subject => <tr key={subject.id} className="border-b"><th scope="row" className={cn(sticky, 'align-top')}><button type="button" className="flex items-start gap-2 text-left hover:underline" aria-label={`Atur ${subject.name}`} onClick={() => setOpened(subject.id)}><span className="mt-1 size-3 shrink-0 rounded-sm" style={{ background: COLORS[subject.color] }} /><span className="min-w-0"><span className="block font-medium">{subject.name}</span><span className="block text-xs font-normal text-muted-foreground">{about(state, subject)}</span></span></button></th>
        {columns.map(({ key, of, classes: own }) => {
          const ids = own.map(({ id }) => id), text = splitOf(lessons, subject.id, ids)
          return <td key={key} className="p-1 text-center align-top"><SaveNumber empty min={0} max={60} className="mx-auto block h-8 w-14 px-1 text-center" aria-label={`Jam ${subject.name} ${of}`} placeholder={text === null ? 'beda' : '–'} value={text ? total(text) : null} onSave={hours => setHours(subject, ids, hours)} />
            {text ? <button type="button" className="mt-0.5 block h-5 w-full text-xs text-muted-foreground tabular-nums hover:text-foreground hover:underline" aria-label={`Pembagian ${subject.name} ${of}: ${text}`} onClick={() => setSplit({ subject, classes: ids, of, text })}>{text}</button> : <span className="mt-0.5 block h-5" />}</td> })}
        <td className="p-1 align-top"><Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Hapus ${subject.name}`} onClick={() => { if (usedBy(subject.id)) setDropping(subject); else void drop(subject) }}><X /></Button></td></tr>)}</tbody>
      <tfoot><tr className="font-medium"><th scope="row" className={sticky}>Jumlah jam</th>{columns.map(({ key, classes: own }) => {
        const all = own.map(({ id }) => classHours(state, id)), low = Math.min(...all), high = Math.max(...all), week = weekOf(bellOfClass(state, own[0]!))
        return <td key={key} className={cn('p-2 text-center tabular-nums', high > week && 'text-destructive')}>{low === high ? high : `${low}–${high}`} / {week}<span className="block text-xs font-normal">{high > week ? `lebih ${high - week}` : high < week ? `sisa ${week - high}` : 'pas'}</span></td> })}<td /></tr></tfoot></table></div>
      : <Empty action={<Button variant="outline" onClick={() => setCommon(true)}>Isi dengan mapel umum</Button>}>Belum ada mapel. Tulis satu per satu di bawah, atau mulai dari daftar umum lalu ubah.</Empty>}
    <form className="flex gap-2" onSubmit={event => void add(event)}><Input className="max-w-64 bg-card" maxLength={100} placeholder="Nama mapel atau kegiatan" aria-label="Nama mapel atau kegiatan" autoComplete="off" value={name} onChange={event => setName(event.target.value)} /><Button variant="outline"><Plus />Tambah</Button></form>
    <Rooms onImport={() => setImporting('rooms')} />
    {split && <SplitDialog cell={split} onClose={() => setSplit(null)} />}
    {common && <CommonDialog onClose={() => setCommon(false)} />}
    {byId(subjects, opened) && <SubjectSheet key={opened} subject={byId(subjects, opened)!} onClose={() => setOpened(null)} />}
    <Import kind={importing ?? 'subjects'} open={!!importing} onClose={() => setImporting(null)} />
    <ConfirmDialog open={!!dropping} onOpenChange={() => setDropping(null)} destructive title={`Hapus ${dropping?.name}?`} description={dropping && `Mapel ini dipakai di ${usedBy(dropping.id)} pelajaran. Semua pelajarannya ikut terhapus.`} confirmLabel="Hapus mapel" onConfirm={() => drop(dropping!)} />
  </>
}

function SplitDialog({ cell: { subject, classes, of, text }, onClose }: { cell: Cell; onClose: () => void }) {
  const { save } = useSchool(), [own, setOwn] = useState(text.split(' ')[0]!), hours = total(text)
  async function use(value: string) {
    let blocks: number[]
    try { blocks = parseSplit(value) } catch (error) { toast.error((error as Error).message); return }
    if (await save('setHours', { subject: subject.id, classes, blocks })) onClose()
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Pembagian {subject.name} {of}</DialogTitle><DialogDescription>{hours} jam seminggu, dibagi menjadi berapa pertemuan?</DialogDescription></DialogHeader>
    <div className="space-y-1.5">{splitOptions(hours).map(blocks => { const value = blocks.join('+'); return <button key={value} type="button" aria-pressed={value === text} className="flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-accent" onClick={() => void use(value)}><span className="font-medium tabular-nums">{value}</span><span className="text-right text-muted-foreground">{splitWords(blocks)}</span></button> })}</div>
    <form className="flex items-end gap-2 border-t pt-4" onSubmit={event => { event.preventDefault(); void use(own) }}><Field label="Atau tulis sendiri" className="flex-1">{id => <Input id={id} className="tabular-nums" placeholder="Contoh: 2+2+1" value={own} onChange={event => setOwn(event.target.value)} />}</Field><Button>Pakai</Button></form></DialogContent></Dialog>
}

function CommonDialog({ onClose }: { onClose: () => void }) {
  const { save } = useSchool(), [off, setOff] = useState<string[]>([]), picked = COMMON.filter(([name]) => !off.includes(name))
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Pilih mapel umum</DialogTitle><DialogDescription>Jamnya berlaku untuk semua kelas dan bisa diubah sesudahnya.</DialogDescription></DialogHeader>
    <div className="grid gap-2 sm:grid-cols-2">{COMMON.map(([name, hours]) => <label key={name} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-accent"><input type="checkbox" className="size-4 accent-primary" checked={!off.includes(name)} onChange={event => setOff(event.target.checked ? off.filter(item => item !== name) : [...off, name])} /><span className="flex-1">{name}</span><span className="text-xs text-muted-foreground tabular-nums">{hours} jam</span></label>)}</div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={!picked.length} onClick={() => void save('addSubjects', { items: picked.map(([name, hours]) => ({ name, blocks: splitOptions(hours)[0]! })) }, `${picked.length} mapel ditambahkan. Sesuaikan jamnya dengan sekolah.`).then(done => { if (done) onClose() })}>Tambahkan</Button></DialogFooter></DialogContent></Dialog>
}

const roomInput = (state: State, id: number, more: Partial<Wanted<'saveRoom'>>): Wanted<'saveRoom'> => { const { name, code, capacity, site } = byId(state.rooms, id)!; return { id, name, code, capacity, site, ...more } }
function Rooms({ onImport }: { onImport: () => void }) {
  const { state, save } = useSchool(), { rooms } = state, [name, setName] = useState(''), [capacity, setCapacity] = useState('1'), [opened, setOpened] = useState<number | null>(null)
  const drop = (room: FullRoom) => save('deleteRoom', { id: room.id }, 'Ruang dihapus.'), room = byId(rooms, opened)
  async function add(event: FormEvent) {
    event.preventDefault()
    if (await save('addRoom', { name, capacity: Math.min(20, Math.max(1, Math.round(Number(capacity)) || 1)) })) { setName(''); setCapacity('1') }
  }
  return <section className="space-y-3 border-t pt-5" aria-label="Ruang sekolah"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Ruang sekolah</h3><Button variant="ghost" size="sm" onClick={onImport}><FileSpreadsheet />Impor ruang</Button></div>
    {rooms.length ? <ul className={`${CARD} divide-y`}>{rooms.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 p-3 text-sm"><SaveInput className="h-8 max-w-56 flex-1 basis-40" maxLength={100} aria-label={`Nama ruang ${item.name}`} value={item.name} onSave={name => save('saveRoom', now => roomInput(now, item.id, { name }))} />
      <label className="flex items-center gap-1.5 text-muted-foreground">Muat<SaveNumber min={1} max={20} className="h-8 w-16 text-center text-foreground" aria-label={`Kapasitas ${item.name}`} value={item.capacity} onSave={capacity => save('saveRoom', now => roomInput(now, item.id, { capacity: capacity! }))} />kelas sekaligus</label>
      <SiteSelect label={`Lokasi ruang ${item.name}`} value={item.site} onSave={site => save('saveRoom', now => roomInput(now, item.id, { site }))} />
      <span className="ml-auto flex"><Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Atur ${item.name}`} onClick={() => setOpened(item.id)}><Settings2 /></Button><Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Hapus ruang ${item.name}`} onClick={() => void drop(item)}><X /></Button></span></li>)}</ul>
      : <p className="text-sm text-muted-foreground">Belum ada ruang khusus. Kosongkan bila semua pelajaran di kelasnya sendiri.</p>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => void add(event)}><Field label="Nama ruang">{id => <Input id={id} className="w-52 bg-card" maxLength={100} placeholder="Misalnya Lab IPA" autoComplete="off" value={name} onChange={event => setName(event.target.value)} />}</Field>
      <Field label="Muat (kelas sekaligus)">{id => <Input id={id} type="number" min={1} max={20} className="w-24 bg-card" value={capacity} onChange={event => setCapacity(event.target.value)} />}</Field><Button variant="outline"><Plus />Tambah ruang</Button></form>
    <Sheet open={!!room} onOpenChange={open => { if (!open) setOpened(null) }}><SheetContent className="w-full overflow-y-auto sm:max-w-xl">{room && <Fragment><SheetHeader><SheetTitle>{room.name}</SheetTitle><SheetDescription>Perubahan langsung tersimpan.</SheetDescription></SheetHeader>
      <div className="space-y-5 px-4 pb-8"><Field label="Kode" className="max-w-40">{id => <SaveInput id={id} maxLength={12} value={room.code} onSave={code => save('saveRoom', now => roomInput(now, room.id, { code: code.trim() }))} />}</Field>
        <Field group label="Waktu kosong" hint="Jam yang tidak bisa dipakai, misalnya ruang disewakan.">{() => <TimesGrid marks={marksOf(state, 'room', room.id)} bells={state.bells} onChange={change => save('setTimes', now => ({ kind: 'room', id: room.id, marks: change(marksOf(now, 'room', room.id)) }))} />}</Field></div></Fragment>}</SheetContent></Sheet>
  </section>
}
