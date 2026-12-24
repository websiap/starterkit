/** @jsxImportSource react */
// The "Hasil" tab of an exam (SPEC 11): release, essays that wait, figures, everybody's score, and who never came.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarPlus, Eye, EyeOff, FileSpreadsheet, PencilLine, Printer, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import type { ExamPage, Recap, ResultRow, ResultsPage } from '../../contract'
import { figures, ranked } from '../../stats'
import { failed } from '../bank/Ask'
import { NATIVE_SELECT } from '../bank/Fields'
import { number } from '../question/Review'
import { BriefText } from '../question/RichText'
import { useClock, useWords } from '../words'
import { Analysis } from './Analysis'
import { Essays } from './Essays'
import { Person } from './Person'

/** `47 menit`; under a minute the seconds. */
export const spent = (seconds: number) => seconds < 60 ? `${seconds} detik` : `${Math.round(seconds / 60)} menit`
const PAGE = 100

export function Results({ page, onMakeup }: { page: ExamPage; onMakeup: (session: number) => void }) {
  const path = `/api/ujian/exams/${page.exam.id}`, { data, error, refetch } = useQuery<ResultsPage>({ queryKey: [`${path}/results`] })
  if (error && !data) return <EmptyState title="Hasil tidak bisa dimuat." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  return data ? <Loaded page={page} data={data} path={path} reload={() => void refetch()} onMakeup={onMakeup} /> : <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
}

function Loaded({ page, data, path, reload, onMakeup }: { page: ExamPage; data: ResultsPage; path: string; reload: () => void; onMakeup: (session: number) => void }) {
  const { exam } = page, { pass } = exam.settings, words = useWords(), who = words.participant.toLowerCase(), { day, time } = useClock()
  const [session, setSession] = useState(''), [group, setGroup] = useState(''), [query, setQuery] = useState(''), [order, setOrder] = useState<'score' | 'name'>('score'), [limit, setLimit] = useState(PAGE), [person, setPerson] = useState<number | null>(null), [essay, setEssay] = useState<number | null>(null), [busy, setBusy] = useState(false)
  const places = useMemo(() => new Map(ranked(data.rows).map(row => [row.id, row.place])), [data.rows]), groups = [...new Set(data.rows.map(row => row.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'))
  const text = query.trim().toLowerCase(), part = data.rows.filter(row => (!session || row.session === Number(session)) && (!group || row.group === group)), byName = (a: ResultRow, b: ResultRow) => a.name.localeCompare(b.name, 'id')
  const found = part.filter(row => !text || `${row.name} ${row.number}`.toLowerCase().includes(text)).sort((a, b) => order === 'name' ? byName(a, b) : (places.get(a.id) ?? Infinity) - (places.get(b.id) ?? Infinity) || byName(a, b))
  const sums = figures(part.flatMap(row => row.score ?? []), pass), waiting = data.rows.filter(row => row.score === null).length, essays = data.essays.filter(item => item.waiting > 0)
  const narrow = (set: (value: string) => void) => (value: string) => { set(value); setLimit(PAGE) }
  async function download() {
    setBusy(true)
    try {
      const [recap, { recapSheets }, { xlsxFile }] = await Promise.all([request<Recap>(`${path}/recap`), import('./recap'), import('./xlsx-write')])
      const file = new Blob([xlsxFile(recapSheets(data, part, recap, { words, pass, places, stamp: iso => `${day(iso)} ${time(iso)}` }))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: `Hasil ${exam.title.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx` })
      link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch (reason) { failed(reason) } finally { setBusy(false) }
  }
  const absent = data.sessions.flatMap(item => { const list = data.absent.filter(row => row.session === item.id); return list.length ? [{ ...item, list }] : [] })
  return <>
    <Release page={page} waiting={waiting} live={data.sessions.filter(item => item.phase !== 'done').length} working={data.working} path={path} />
    {data.working > 0 && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{data.working} {who} masih mengerjakan.<Button variant="ghost" size="sm" onClick={reload}><RefreshCw />Muat ulang</Button></p>}
    {essays.length > 0 && <section className="space-y-2"><h2 className="font-semibold">Uraian yang perlu dikoreksi</h2><ul className="divide-y rounded-xl border bg-card">{essays.map(item => <li key={item.id} className="flex items-center gap-3 p-3 sm:px-4"><div className="min-w-0 flex-1"><div className="line-clamp-1 break-words">{item.n}. <BriefText text={item.body} /></div><p className="text-sm text-muted-foreground">{item.waiting} jawaban menunggu</p></div><Button size="sm" onClick={() => setEssay(item.id)}><PencilLine />Koreksi</Button></li>)}</ul></section>}
    {!data.rows.length ? <EmptyState title="Belum ada yang mengumpulkan." description="Nilai muncul di sini begitu jawaban pertama dikumpulkan." /> : <Tabs defaultValue="nilai" className="gap-4"><TabsList><TabsTrigger value="nilai" className="px-4">Nilai</TabsTrigger><TabsTrigger value="analisis" className="px-4">Analisis soal</TabsTrigger></TabsList><TabsContent value="analisis"><Analysis path={path} /></TabsContent><TabsContent value="nilai" className="space-y-4">
      {sums && <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-6">{([['Rata-rata', number(sums.average)], ['Tertinggi', number(sums.highest)], ['Terendah', number(sums.lowest)], ['Simpangan baku', number(sums.spread)], ['Lulus', sums.passed === null ? '–' : `${Math.round(sums.passed * 100)}%`], ['Sudah dinilai', `${sums.count} dari ${part.length}`]] as const).map(([label, value]) => <div key={label} className="bg-card p-3 sm:p-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-xl font-semibold tabular-nums">{value}</dd></div>)}</dl>}
      <div className="flex flex-wrap items-center gap-2"><Input className="w-full bg-card sm:w-56" placeholder={`Cari nama${data.rows.some(row => row.number) ? ' atau nomor' : ''}`} aria-label={`Cari ${who}`} value={query} onChange={event => narrow(setQuery)(event.target.value)} />
        {data.sessions.length > 1 && <select className={`${NATIVE_SELECT} max-w-44`} aria-label="Sesi" value={session} onChange={event => narrow(setSession)(event.target.value)}><option value="">Semua sesi</option>{data.sessions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
        {groups.length > 1 && <select className={`${NATIVE_SELECT} max-w-44`} aria-label={words.group} value={group} onChange={event => narrow(setGroup)(event.target.value)}><option value="">Semua {words.group.toLowerCase()}</option>{groups.map(name => <option key={name} value={name}>{name}</option>)}</select>}
        <select className={NATIVE_SELECT} aria-label="Urutan" value={order} onChange={event => setOrder(event.target.value as 'score' | 'name')}><option value="score">Nilai tertinggi</option><option value="name">Nama A–Z</option></select>
        <Button asChild variant="outline" className="ml-auto"><Link to={`/app/ujian/${exam.id}/rekap`}><Printer />Cetak</Link></Button><Button variant="outline" disabled={busy} onClick={() => void download()}><FileSpreadsheet />{busy ? 'Menyiapkan…' : 'Unduh Excel'}</Button></div>
      {!found.length ? <EmptyState title={`Tidak ada ${who} yang cocok.`} /> : <div className="rounded-xl border bg-card"><Table><TableHeader><TableRow><TableHead className="w-10 text-right">#</TableHead><TableHead>Nama</TableHead><TableHead className="text-right">Nilai</TableHead><TableHead className="hidden sm:table-cell">Waktu</TableHead><TableHead className="hidden md:table-cell">Pelanggaran</TableHead><TableHead className="hidden md:table-cell">Sesi</TableHead></TableRow></TableHeader>
        <TableBody>{found.slice(0, limit).map(row => <TableRow key={row.id} className="cursor-pointer" onClick={() => setPerson(row.id)}><TableCell className="text-right text-muted-foreground tabular-nums">{places.get(row.id) ?? '–'}</TableCell>
          <TableCell className="whitespace-normal"><button type="button" className="text-left font-medium break-words outline-none hover:underline focus-visible:underline" onClick={event => { event.stopPropagation(); setPerson(row.id) }}>{row.name}</button><span className="block text-xs text-muted-foreground">{[row.number, row.group, row.tries > 1 && `terbaik dari ${row.tries} percobaan`, row.submitted_by === 'time' && 'waktu habis', row.submitted_by === 'proctor' && 'dikumpulkan pengawas'].filter(Boolean).join(' · ')}</span></TableCell>
          <TableCell className="text-right"><Score row={row} pass={pass} /></TableCell><TableCell className="hidden sm:table-cell">{spent(row.seconds)}</TableCell><TableCell className="hidden tabular-nums md:table-cell">{row.violations || '–'}</TableCell><TableCell className="hidden whitespace-normal md:table-cell">{data.sessions.find(item => item.id === row.session)?.name}</TableCell></TableRow>)}</TableBody></Table>
        {found.length > limit && <div className="border-t p-2 text-center"><Button variant="ghost" onClick={() => setLimit(limit + PAGE)}>Tampilkan {Math.min(PAGE, found.length - limit)} lagi dari {found.length}</Button></div>}</div>}
    </TabsContent></Tabs>}
    {absent.map(item => <section key={item.id} className="space-y-2 rounded-xl border bg-card p-4"><div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold">{item.list.length} {who} tidak ikut {item.name}</h2>{exam.status === 'published' && <Button variant="outline" size="sm" onClick={() => onMakeup(item.id)}><CalendarPlus />Buat susulan</Button>}</div>
      <p className="text-sm text-muted-foreground">{item.list.map(row => row.group ? `${row.name} (${row.group})` : row.name).join(', ')}</p></section>)}
    {person !== null && <Person exam={exam} id={person} place={places.get(person) ?? null} onOpen={setPerson} onClose={() => setPerson(null)} />}
    {essay !== null && <Essays exam={exam.id} essays={data.essays} id={essay} onOpen={setEssay} onClose={() => setEssay(null)} />}
  </>
}
function Score({ row: { score }, pass }: { row: ResultRow; pass: number | null }) {
  if (score === null) return <Badge variant="outline">Menunggu koreksi</Badge>
  return <><b className="font-semibold tabular-nums">{number(score)}</b>{pass !== null && <span className={`block text-xs ${score >= pass ? 'text-success' : 'text-destructive'}`}>{score >= pass ? 'Lulus' : 'Belum lulus'}</span>}</>
}

const CONTENT = { score: 'nilainya', answers: 'nilai, kunci jawaban, dan pembahasannya' }
/** Whether participants see their results, and the button for an owner who decides that by hand. */
function Release({ page: { exam }, waiting, live, working, path }: { page: ExamPage; waiting: number; live: number; working: number; path: string }) {
  const [asking, setAsking] = useState(false), { release, shows } = exam.settings, { day, time } = useClock(), who = useWords().participant, on = exam.released_at !== null
  const set = async (next: boolean) => { await request(`${path}/release`, 'POST', { on: next }); toast.success(next ? 'Hasil diumumkan.' : 'Hasil disembunyikan lagi.') }
  const now = release === 'hand' ? on ? `Diumumkan ${day(exam.released_at!)} pukul ${time(exam.released_at!)}. ${who} melihat ${CONTENT[shows]}.` : `Belum diumumkan. ${who} belum melihat nilainya.`
    : release === 'submit' ? `${who} melihat nilainya langsung setelah mengumpulkan.${shows === 'answers' ? live > 1 ? ' Kunci dan pembahasan menyusul setelah sesi lain selesai.' : ' Kunci dan pembahasan ikut terlihat.' : ''}`
    : live || working ? `Diumumkan otomatis setelah semua sesi selesai.` : `Sudah diumumkan. ${who} melihat ${CONTENT[shows]}.`
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4"><p className="min-w-48 flex-1 text-sm">{now}</p>
    {release === 'hand' && (on ? <Button variant="outline" onClick={() => void set(false).catch(failed)}><EyeOff />Sembunyikan lagi</Button> : <Button onClick={() => setAsking(true)}><Eye />Umumkan hasil</Button>)}
    <ConfirmDialog open={asking} onOpenChange={setAsking} title="Umumkan hasil?" confirmLabel="Umumkan" onConfirm={() => set(true)}
      description={[`${who} bisa melihat ${CONTENT[shows]} di halaman masuknya.`, waiting > 0 && `${waiting} pengerjaan masih menunggu koreksi uraian; nilainya menyusul.`, (live > 0 || working > 0) && `${live ? `${live} sesi ujian ini masih berjalan atau akan datang` : `${working} ${who.toLowerCase()} masih mengerjakan`}${shows === 'answers' ? ', dan kunci jawabannya ikut terlihat, jadi bisa sampai ke yang belum selesai' : ''}.`, 'Kamu bisa menyembunyikannya lagi.'].filter(Boolean).join(' ')} />
  </div>
}
