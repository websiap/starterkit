/** @jsxImportSource react */
// Step 6: check the data, let the solver work, and keep each result as a draft (SPEC 8 and 9).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleX, LayoutGrid, Loader2, RefreshCw, Square, TriangleAlert, Users, WandSparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { checkData, statusOf, unplaced, type Finding } from '../../check'
import { LIMITS, type Draft, type Preference } from '../../contract'
import { TOO_MANY_DRAFTS, byId, draftsOf } from '../../data'
import { compile, moveText, open, why, whyText, type Model, type Placement, type Priority, type Timetable } from '../../rules'
import { keep } from '../../solver'
import { CARD, Chip, Chips, Empty, Field, SELECT, Title } from '../bits'
import { TIMES, useRun } from '../generate/run'
import { useLinks } from '../links'
import { draftKey, useSchool } from '../school'
import { Drafts } from './Drafts'
import { useStep } from './steps'

const RULES: [Preference, string][] = [['classGaps', 'Kelas tidak punya jam kosong di tengah hari'], ['teacherGaps', 'Jam kosong guru di antara pelajaran sedikit'], ['spread', 'Pertemuan satu mapel tersebar dalam seminggu']]
const PRIORITIES: [Priority, string][] = [['ignore', 'Abaikan'], ['important', 'Penting'], ['veryImportant', 'Sangat penting']]

export function Make() {
  const { state } = useSchool(), { running, result } = useRun(), [, go] = useStep()
  const model = useMemo(() => compile(state), [state])
  if (!state.lessons.length) return <><Title text="Buat jadwal" hint="Aplikasi mencari tempat untuk setiap pelajaran tanpa bentrok." /><Empty action={<Button variant="outline" onClick={() => go('mapel')}>Isi mapel</Button>}>Isi kelas, mapel, dan jamnya dulu.</Empty></>
  return <>{running ? <Working /> : result ? <Finished model={model} /> : <Prepare model={model} />}<Drafts model={model} /></>
}

/** The base draft's placements, or [] for an empty timetable; undefined while they load. */
function useBase(): Placement[] | undefined {
  const { state } = useSchool(), { options } = useRun(), info = byId(state.drafts, options.from)
  const { data } = useQuery<Draft>({ queryKey: info ? draftKey(info) : ['no draft'], staleTime: Infinity, enabled: info !== undefined })
  return info ? data?.placements : []
}

function Prepare({ model }: { model: Model }) {
  const { state, save } = useSchool(), { options, setOptions, start } = useRun(), base = useBase()
  const { classes } = state, skipped = options.skipped.filter(id => byId(classes, id)), chosen = classes.map(({ id }) => id).filter(id => !skipped.includes(id)), all = !skipped.length
  const from = byId(state.drafts, options.from), key = skipped.join()
  const { errors, warnings } = useMemo(() => checkData(state, model, from && base ? keep(model, base, key ? classes.map(({ id }) => id).filter(id => !key.split(',').includes(String(id))) : null).fixed : []), [state, model, from, base, key, classes])
  const work = state.lessons.some(lesson => lesson.classes.every(id => chosen.includes(id))), full = draftsOf(state).length >= LIMITS.drafts
  return <>
    <Title text="Buat jadwal" hint="Aplikasi mencari tempat untuk setiap pelajaran tanpa bentrok. Hasilnya menjadi draf baru." />
    <section className="space-y-2" aria-label="Cek data"><h3 className="font-semibold">Cek data</h3>
      {errors.length + warnings.length ? <Findings errors={errors} warnings={warnings} from={from?.id} /> : <p className="flex items-center gap-2 text-sm"><CircleCheck className="size-4 text-success" />Tidak ada masalah pada data.</p>}
      {errors.length > 0 && <p className="text-sm text-muted-foreground">Jadwal tetap bisa dibuat, tetapi sebagian pelajaran tidak akan mendapat tempat.</p>}</section>
    <Field group label="Kelas">{() => <div className="flex flex-wrap gap-1.5"><Chip on={all} onClick={() => setOptions({ ...options, skipped: all ? classes.map(({ id }) => id) : [] })}>Semua</Chip>
      <Chips items={classes} value={chosen} onChange={value => setOptions({ ...options, skipped: classes.map(({ id }) => id).filter(id => !value.includes(id)) })} /></div>}</Field>
    <Field label="Mulai dari" hint={from ? `Pelajaran yang dikunci${all ? '' : ' dan pelajaran kelas lain'} tetap di tempatnya. ${from.name} sendiri tidak berubah.` : all ? 'Semua pelajaran disusun dari awal.' : 'Hanya kelas yang dipilih yang mendapat jadwal.'}>{id => <select id={id} className={`${SELECT} w-full sm:w-72`} value={from?.id ?? 0} onChange={event => setOptions({ ...options, from: Number(event.target.value) })}><option value={0}>Jadwal kosong</option>{draftsOf(state).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>
    <section className="space-y-2" aria-label="Yang diutamakan"><h3 className="text-sm font-medium">Yang diutamakan</h3><div className={`${CARD} divide-y px-4`}>{RULES.map(([rule, label]) => <div key={rule} role="group" aria-label={label} className="flex flex-wrap items-center justify-between gap-2 py-3"><span className="text-sm">{label}</span><div className="flex flex-wrap gap-1.5">{PRIORITIES.map(([value, name]) => <Chip key={value} on={state.about.priorities[rule] === value} onClick={() => void save('setPriority', { rule, value })}>{name}</Chip>)}</div></div>)}</div></section>
    <Field group label="Waktu mencari" hint="Berhenti lebih cepat bila sudah tidak bisa lebih baik.">{() => <div className="flex flex-wrap gap-1.5">{TIMES.map(({ limit, label, hint }) => <Chip key={limit} on={options.limit === limit} onClick={() => setOptions({ ...options, limit })}>{label} <span className="opacity-75">({hint})</span></Chip>)}</div>}</Field>
    {full && <p role="status" className="text-sm text-destructive">{TOO_MANY_DRAFTS}</p>}
    <Button size="lg" className="w-full sm:w-auto" disabled={!work || full || !base} onClick={() => start(base!)}><WandSparkles />{errors.length ? 'Tetap buat jadwal' : 'Buat jadwal'}</Button>
  </>
}

const SHOWN = 8
/** `from` is the draft to start from: what is wrong with its locked lessons is put right on the board. */
function Findings({ errors, warnings, from }: { errors: Finding[]; warnings: Finding[]; from: number | undefined }) {
  const [, go] = useStep(), links = useLinks(), [all, setAll] = useState(false), rows = [...errors.map(item => ({ ...item, bad: true })), ...warnings.map(item => ({ ...item, bad: false }))]
  return <ul className={`${CARD} divide-y px-4`}>{rows.slice(0, all ? undefined : SHOWN).map(({ text, fix, bad }, i) => <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">{bad ? <CircleX aria-label="Masalah" className="size-4 shrink-0 text-destructive" /> : <TriangleAlert aria-label="Perhatian" className="size-4 shrink-0 text-warning" />}
    <span className="min-w-0 flex-1 basis-60 text-sm">{text}</span>{fix && <Button variant="outline" size="sm" onClick={() => go(fix.step)}>{fix.action}</Button>}{!fix && from && <Button asChild variant="outline" size="sm"><Link to={links.board(from)}>Buka di papan</Link></Button>}</li>)}
    {!all && rows.length > SHOWN && <li className="py-2"><Button variant="ghost" size="sm" onClick={() => setAll(true)}>Tampilkan {rows.length - SHOWN} lainnya</Button></li>}</ul>
}

const Numbers = ({ items }: { items: [string, string | number][] }) => <dl className="grid grid-cols-2 gap-4 text-sm sm:flex sm:flex-wrap sm:gap-x-10">{items.map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}</dl>

function Working() {
  const { running, stop, options } = useRun(), { progress, seconds, stopping } = running!, { placed, total } = progress ?? { placed: 0, total: 0 }
  return <><Title text="Membuat jadwal" hint="Langkah lain boleh dibuka. Jangan tutup halaman ini sampai selesai." />
    <div className={`${CARD} space-y-5 p-5`}>
      <div className="space-y-2"><p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />{stopping ? 'Menghentikan…' : !progress || placed < total ? 'Mencari tempat…' : 'Semua sudah mendapat tempat. Merapikan jam kosong…'}</p>
        <div role="progressbar" aria-label="Mendapat tempat" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={placed} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${total ? placed / total * 100 : 0}%` }} /></div></div>
      <Numbers items={[['Mendapat tempat', progress ? `${placed} dari ${total}` : '–'], ['Waktu', `${Math.floor(seconds)} dari ${options.limit} detik`], ['Jam kosong kelas', progress?.classGaps ?? '–'], ['Jam kosong guru', progress?.teacherGaps ?? '–']]} />
      <Button variant="outline" disabled={!progress || stopping} onClick={stop}><Square />Berhenti dan pakai hasil terbaik</Button></div></>
}

function Finished({ model }: { model: Model }) {
  const { state } = useSchool(), { result, start, keep: again, clear } = useRun(), [, go] = useStep(), links = useLinks(), base = useBase(), { placements, classes, seconds, draft, failed } = result!
  const timetable = useMemo(() => open(model, placements), [model, placements]), status = useMemo(() => statusOf(state, timetable), [state, timetable])
  const left = unplaced(timetable, classes), info = byId(state.drafts, draft), full = draftsOf(state).length >= LIMITS.drafts
  const text = classes && !left.length && !status.clashes ? 'Semua pelajaran kelas yang dipilih mendapat tempat' : status.text
  return <><Title text={text} hint={`${info ? `Disimpan sebagai ${info.name}, selesai` : 'Selesai'} dalam ${Math.max(1, Math.round(seconds))} detik.`} />
    {failed && <Alert variant="destructive"><AlertDescription className="space-y-3"><p>Hasilnya belum tersimpan. {failed}</p><Button variant="outline" size="sm" onClick={again}>Simpan lagi</Button></AlertDescription></Alert>}
    <div className={`${CARD} p-5`}><Numbers items={[['Mendapat tempat', `${status.placed} dari ${status.total}`], ['Tanpa guru', status.noTeacher], ['Bentrok', status.clashes], ['Jam kosong kelas', status.classGaps], ['Jam kosong guru', status.teacherGaps], ...(state.sites.length ? [['Hari guru pindah lokasi', status.siteDays] as [string, number]] : [])]} /></div>
    {left.length > 0 && <section className="space-y-2" aria-label="Kenapa tidak mendapat tempat"><h3 className="font-semibold">Kenapa tidak mendapat tempat</h3><Reasons timetable={timetable} blocks={left} /></section>}
    <div className="flex flex-wrap gap-2">{draft !== null && <Button asChild><Link to={links.board(draft)}><LayoutGrid />Buka di papan</Link></Button>}{status.noTeacher > 0 && <Button variant="outline" onClick={() => go('tugas')}><Users />Bagi tugas</Button>}
      <Button variant="outline" disabled={!base || !draft || full} title={full ? TOO_MANY_DRAFTS : 'Mencari lagi dari awal dengan urutan lain; hasilnya draf baru'} onClick={() => start(base!)}><RefreshCw />Coba lagi</Button>{draft !== null && <Button variant="ghost" onClick={clear}>Kembali ke pilihan</Button>}</div></>
}

/** Why blocks have no place, and which one lesson stands in the way. Blocks of a lesson with the same length are one row. */
export function Reasons({ timetable, blocks }: { timetable: Timetable; blocks: number[] }) {
  const [all, setAll] = useState(false), { model } = timetable, rows = new Map<string, number[]>()
  for (const b of blocks) { const { lesson, length } = model.blocks[b]!, key = `${lesson} ${length}`; rows.set(key, [...rows.get(key) ?? [], b]) }
  return <ul className={`${CARD} divide-y px-4 text-sm`}>{[...rows].slice(0, all ? undefined : SHOWN).map(([key, [b, ...more]]) => { const reason = why(timetable, b!); return <li key={key} className="py-3">{whyText(model, b!, reason)} {moveText(model, b!, reason)}{more.length > 0 && ` Berlaku untuk ${more.length + 1} pertemuan.`}</li> })}
    {!all && rows.size > SHOWN && <li className="py-2"><Button variant="ghost" size="sm" onClick={() => setAll(true)}>Tampilkan {rows.size - SHOWN} lainnya</Button></li>}</ul>
}
