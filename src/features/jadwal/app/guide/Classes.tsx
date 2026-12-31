/** @jsxImportSource react */
// Step 2: classes by level, and the sites of a school that has more than one.
import { useState, type FormEvent } from 'react'
import { FileSpreadsheet, MapPin, Plus, Settings2, X } from 'lucide-react'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { LIMITS, type FullClass, type Input as Wanted, type State } from '../../contract'
import { byId, levelsOf, marksOf } from '../../data'
import { CARD, Empty, Field, SELECT, SaveInput, SaveNumber, SaveSelect, Title } from '../bits'
import { Import } from '../import/Import'
import { useSchool } from '../school'
import { TimesGrid } from './TimesGrid'

type Naming = Wanted<'addLevel'>['naming']
const classInput = (state: State, id: number, more: Partial<Wanted<'saveClass'>>): Wanted<'saveClass'> => { const { name, code, level, bell, room, site } = byId(state.classes, id)!; return { id, name, code, level, bell, room, site, ...more } }

/** A record's site; nothing in a school with one site. */
export function SiteSelect({ label, value, onSave }: { label: string; value: number | null; onSave: (site: number) => Promise<unknown> }) {
  const { sites } = useSchool().state
  return sites.length ? <SaveSelect aria-label={label} className="h-8 max-w-36 border-0 bg-transparent px-1.5 text-xs text-muted-foreground" value={value ?? ''} onSave={site => onSave(Number(site))}>{sites.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</SaveSelect> : null
}

export function Classes() {
  const { state, save } = useSchool(), { classes, bells } = state
  const [level, setLevel] = useState(''), [naming, setNaming] = useState<Naming>('letters'), [count, setCount] = useState('2'), [bell, setBell] = useState(0)
  const [importing, setImporting] = useState(false), [opened, setOpened] = useState<number | null>(null), [dropping, setDropping] = useState<FullClass | null>(null)
  const lessons = dropping ? state.lessons.filter(lesson => lesson.classes.includes(dropping.id)).length : 0
  async function add(event: FormEvent) {
    event.preventDefault()
    const n = naming === 'none' ? 1 : Math.min(26, Math.max(1, Math.round(Number(count)) || 1))
    if (await save('addLevel', { level, naming, count: n, bell: byId(bells, bell)?.id ?? bells[0]!.id })) { setLevel(''); document.getElementById('level')?.focus() }
  }
  const drop = (item: FullClass) => save('deleteClass', { id: item.id }, `${item.name} dihapus.`)
  const item = byId(classes, opened)
  return <>
    <Title text="Kelas" hint="Tulis tingkatnya dan berapa kelas di dalamnya. Kelas baru di tingkat yang sudah ada mengikuti mapel tingkat itu."><Button variant="outline" onClick={() => setImporting(true)}><FileSpreadsheet />Impor</Button></Title>
    <form className={`${CARD} flex flex-wrap items-end gap-3 p-4`} onSubmit={event => void add(event)}>
      <Field label="Tingkat" className="flex-1 basis-32">{() => <Input id="level" aria-label="Tingkat" maxLength={30} placeholder="Misalnya VII" autoComplete="off" value={level} onChange={event => setLevel(event.target.value)} />}</Field>
      <Field label="Penamaan">{id => <select id={id} className={SELECT} value={naming} onChange={event => setNaming(event.target.value as Naming)}><option value="letters">Huruf (A, B)</option><option value="numbers">Angka (1, 2)</option><option value="none">Tanpa tambahan</option></select>}</Field>
      <Field label="Jumlah kelas">{id => <Input id={id} type="number" min={1} max={26} className="w-24" disabled={naming === 'none'} value={naming === 'none' ? '1' : count} onChange={event => setCount(event.target.value)} />}</Field>
      {bells.length > 1 && <Field label="Pola jam">{id => <select id={id} className={SELECT} value={byId(bells, bell)?.id ?? bells[0]!.id} onChange={event => setBell(Number(event.target.value))}>{bells.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>}
      <Button><Plus />Tambah kelas</Button>
    </form>
    {levelsOf(classes).map(name => {
      const own = classes.filter(item => item.level === name), shared = own.every(item => item.bell === own[0]!.bell)
      return <section key={name} className={`${CARD} space-y-3 p-4`} aria-label={`Tingkat ${name}`}>
        <div className="flex flex-wrap items-center gap-3"><h3 className="flex-1 font-semibold">{name ? `Tingkat ${name}` : 'Tanpa tingkat'} <span className="font-normal text-muted-foreground">{own.length} kelas</span></h3>
          {bells.length > 1 && <SaveSelect aria-label={`Pola jam tingkat ${name}`} value={shared ? own[0]!.bell : ''} onSave={bell => save('setLevelBell', { level: name, bell: Number(bell) })}>{!shared && <option value="" disabled>Berbeda-beda</option>}{bells.map(({ id, name }) => <option key={id} value={id}>Jam {name}</option>)}</SaveSelect>}</div>
        <ul className="flex flex-wrap gap-2">{own.map(item => <li key={item.id} className="flex items-center rounded-md border bg-background">
          <SaveInput className="h-9 w-28 border-0 bg-transparent shadow-none dark:bg-transparent" aria-label={`Nama kelas ${item.name}`} maxLength={100} value={item.name} onSave={name => save('saveClass', now => classInput(now, item.id, { name }))} />
          <SiteSelect label={`Lokasi ${item.name}`} value={item.site} onSave={site => save('saveClass', now => classInput(now, item.id, { site }))} />
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Atur ${item.name}`} onClick={() => setOpened(item.id)}><Settings2 /></Button>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Hapus ${item.name}`} onClick={() => { if (state.lessons.some(lesson => lesson.classes.includes(item.id))) setDropping(item); else void drop(item) }}><X /></Button></li>)}</ul>
      </section>
    })}
    {classes.length ? <Sites /> : <Empty>Belum ada kelas.</Empty>}
    <Import kind="classes" open={importing} onClose={() => setImporting(false)} />
    <Sheet open={!!item} onOpenChange={open => { if (!open) setOpened(null) }}><SheetContent className="w-full overflow-y-auto sm:max-w-xl">{item && <ClassForm item={item} />}</SheetContent></Sheet>
    <ConfirmDialog open={!!dropping} onOpenChange={() => setDropping(null)} destructive title={`Hapus ${dropping?.name}?`} description={`Kelas ini punya ${lessons} pelajaran. Pelajarannya ikut terhapus, kecuali yang digabung dengan kelas lain.`} confirmLabel="Hapus kelas" onConfirm={() => drop(dropping!)} />
  </>
}

function ClassForm({ item }: { item: FullClass }) {
  const { state, save } = useSchool(), set = (more: Partial<Wanted<'saveClass'>>) => save('saveClass', now => classInput(now, item.id, more))
  return <><SheetHeader><SheetTitle>{item.name}</SheetTitle><SheetDescription>Perubahan langsung tersimpan.</SheetDescription></SheetHeader>
    <div className="space-y-5 px-4 pb-8"><div className="grid gap-4 sm:grid-cols-2">
      <Field label="Kode" hint="Untuk kotak yang sempit di jadwal.">{id => <SaveInput id={id} maxLength={12} value={item.code} onSave={code => set({ code: code.trim() })} />}</Field>
      <Field label="Tingkat">{id => <SaveInput id={id} maxLength={30} value={item.level} onSave={level => set({ level })} />}</Field>
      {state.bells.length > 1 && <Field label="Pola jam">{id => <SaveSelect id={id} className="w-full" value={item.bell} onSave={bell => set({ bell: Number(bell) })}>{state.bells.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</SaveSelect>}</Field>}
      {state.rooms.length > 0 && <Field label="Ruang tetap" hint="Dipakai untuk pelajaran tanpa ruang khusus.">{id => <SaveSelect id={id} className="w-full" value={item.room ?? ''} onSave={room => set({ room: Number(room) || null })}><option value="">Ruang kelasnya sendiri</option>{state.rooms.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</SaveSelect>}</Field>}
      {state.teachers.length > 0 && <Field label="Guru kelas">{id => <SaveSelect id={id} className="w-full" value={item.teacher ?? ''} onSave={teacher => save('setClassTeacher', { id: item.id, teacher: Number(teacher) || null })}><option value="">Belum dipilih</option>{state.teachers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</SaveSelect>}</Field>}</div>
      <Field group label="Waktu kosong" hint="Jam yang tidak dipakai kelas ini, misalnya pulang lebih awal.">{() => <TimesGrid marks={marksOf(state, 'class', item.id)} bells={state.bells.filter(({ id }) => id === item.bell)} onChange={change => save('setTimes', now => ({ kind: 'class', id: item.id, marks: change(marksOf(now, 'class', item.id)) }))} />}</Field></div></>
}

/** Only for schools at more than one site; the others see one line. */
function Sites() {
  const { state, save } = useSchool(), { sites, travel } = state
  if (!sites.length) return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4 text-sm"><p className="flex-1 basis-60 text-muted-foreground">Ada guru yang mengajar di gedung atau kampus berjauhan? Jadwalnya bisa diberi waktu untuk pindah.</p><Button variant="outline" size="sm" onClick={() => void save('useSites', {})}><MapPin />Lebih dari satu lokasi</Button></div>
  const add = () => save('addSite', now => { let n = now.sites.length + 1; while (now.sites.some(({ name }) => name.toLowerCase() === `lokasi ${n}`)) n++; return { name: `Lokasi ${n}` } })
  return <section className={`${CARD} space-y-4 p-4`} aria-label="Lokasi"><div className="space-y-1"><h3 className="font-semibold">Lokasi</h3><p className="text-sm text-muted-foreground">Pilih lokasi di samping nama tiap kelas. Guru yang pindah lokasi pada hari yang sama diberi waktu di antara dua pelajaran.</p></div>
    <label className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Waktu pindah</span><SaveNumber min={0} max={240} step={5} className="w-20" value={travel} onSave={minutes => save('setTravel', { minutes: minutes! })} /><span className="text-muted-foreground">menit</span></label>
    <div className="flex flex-wrap items-center gap-2">{sites.map(({ id, name }, i) => <span key={id} className="flex items-center rounded-md border bg-background"><SaveInput className="w-40 border-0 bg-transparent shadow-none dark:bg-transparent" aria-label={`Nama lokasi ${i + 1}`} maxLength={60} value={name} onSave={name => save('renameSite', { id, name })} />
      <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Hapus lokasi ${name}`} onClick={() => void save('deleteSite', { id }, 'Lokasi dihapus.')}><X /></Button></span>)}
      {sites.length < LIMITS.sites && <Button variant="outline" size="sm" onClick={() => void add()}><Plus />Lokasi</Button>}</div></section>
}
