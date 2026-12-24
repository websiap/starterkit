/** @jsxImportSource react */
// `/app/pengawasan/<session>`: the proctor's live screen (SPEC 9). The list is read once; after that the socket brings each change.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, CircleDashed, Eye, Lock, Megaphone, MonitorPlay, Pause, PencilLine, Play, Printer, RefreshCw, Square, WifiOff, type LucideIcon } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { LogRow, WatchEvent, WatchPage, WatchRow } from '../../contract'
import { failed } from '../bank/Ask'
import { countdown } from '../clock-text'
import { copyText, linkOf } from '../Home'
import { openSocket } from '../socket'
import { useClock, useWords } from '../words'
import { Message, PersonSheet } from './Person'

export type Status = 'locked' | 'offline' | 'active' | 'absent' | 'submitted'
export const STATUS: Record<Status, { label: string; icon: LucideIcon; tone: string }> = {
  locked: { label: 'Terkunci', icon: Lock, tone: 'bg-destructive text-white' }, offline: { label: 'Terputus', icon: WifiOff, tone: 'bg-warning text-warning-foreground' }, active: { label: 'Mengerjakan', icon: PencilLine, tone: 'bg-success text-success-foreground' },
  absent: { label: 'Belum masuk', icon: CircleDashed, tone: 'border-border bg-transparent text-foreground' }, submitted: { label: 'Selesai', icon: Check, tone: 'bg-secondary text-secondary-foreground' },
}
const ORDER = Object.keys(STATUS) as Status[]
/** `ends`: by this device's clock; while the session is paused the time left stands still. */
type Held = WatchRow & { ends: number }
export type Seen = { key: string; name: string; number: string; group: string; row: Held | null; status: Status }

export default function Watch() {
  const { session } = useParams(), path = `/api/ujian/sessions/${session}`
  // The socket says when to read again, so coming back to the tab does not.
  const { data, error, refetch, dataUpdatedAt } = useQuery<WatchPage>({ queryKey: [`${path}/watch`], refetchOnWindowFocus: false, refetchOnReconnect: false })
  if (error && !data) return <EmptyState icon={MonitorPlay} title={error.message} description="Sesi ini mungkin sudah dihapus, atau kamu bukan pengawasnya." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  return data ? <Screen key={data.id} page={data} at={dataUpdatedAt} path={path} reload={() => void refetch()} /> : <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>
}

function useRows(page: WatchPage, at: number, path: string, reload: () => void) {
  const [rows, setRows] = useState<Map<number, Held>>(new Map()), [online, setOnline] = useState<Set<number>>(new Set()), [connected, setConnected] = useState(false), again = useRef(reload)
  useEffect(() => { again.current = reload })
  useEffect(() => { setRows(new Map(page.rows.map(row => [row.id, { ...row, ends: at + row.left }]))) }, [page, at])
  useEffect(() => {
    let first = true
    const hear = (event: WatchEvent) => {
      if (event.t === 'refresh') again.current()
      if (event.t === 'who') setOnline(new Set(event.ids))
      if (event.t === 'online') setOnline(old => { const next = new Set(old); if (event.on) next.add(event.id); else next.delete(event.id); return next })
      if (event.t === 'row') setRows(old => new Map(old).set(event.row.id, { ...event.row, number: old.get(event.row.id)?.number ?? '', ends: Date.now() + event.row.left }))
    }
    return openSocket<WatchEvent>(`${path}/live`, { onEvent: hear, say: 'who', every: 30_000, onChange: open => { setConnected(open); if (open && !first) again.current(); first = false } })
  }, [path])
  return { rows, online, connected }
}

function Screen({ page, at, path, reload }: { page: WatchPage; at: number; path: string; reload: () => void }) {
  const { rows, online, connected } = useRows(page, at, path, reload), { range, time } = useClock(), who = useWords().participant, closed = page.phase === 'done'
  const [filter, setFilter] = useState<Status | null>(null), [query, setQuery] = useState(''), [shown, setShown] = useState<string | null>(null), [token, setToken] = useState(false), [dialog, setDialog] = useState<'message' | 'close' | null>(null), [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  const list = useMemo(() => {
    const latest = new Map<string, Held>()
    for (const row of rows.values()) { const key = row.participant === null ? `a${row.id}` : `p${row.participant}`, old = latest.get(key); if (!old || old.id < row.id) latest.set(key, row) }
    const status = (row: Held | null): Status => !row ? 'absent' : row.status === 'active' ? online.has(row.id) ? 'active' : 'offline' : row.status
    const people: Seen[] = page.people.map(person => { const row = latest.get(`p${person.id}`) ?? null; latest.delete(`p${person.id}`); return { key: `p${person.id}`, name: person.name, number: person.number, group: person.group, row, status: status(row) } })
    for (const [key, row] of latest) people.push({ key, name: row.name, number: row.number, group: row.group, row, status: status(row) })
    return people.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name, 'id'))
  }, [rows, online, page.people])
  const count = (status: Status) => list.filter(person => person.status === status).length, text = query.trim().toLowerCase(), found = list.filter(person => (!filter || person.status === filter) && (!text || `${person.name} ${person.number}`.toLowerCase().includes(text))), person = list.find(item => item.key === shown), working = count('active') + count('offline') + count('locked')
  // Locked participants need the proctor now, also one who looks at another tab.
  const locked = count('locked')
  useEffect(() => { const title = document.title.replace(/^\(\d+\) /, ''); document.title = locked ? `(${locked}) ${title}` : title; return () => { document.title = title } }, [locked])
  const act = (what: string, body: unknown, done: string) => request(`${path}/${what}`, 'POST', body).then(() => { toast.success(done) }, failed)
  const left = (seen: Seen) => !seen.row || seen.row.status === 'submitted' ? '–' : countdown(page.paused ? seen.row.left : seen.row.ends - now)
  const unlock = (seen: Seen) => seen.status === 'locked' && <Button size="sm" onClick={event => { event.stopPropagation(); void act(`attempts/${seen.row!.id}/unlock`, {}, 'Kunci dibuka.') }}>Buka kunci</Button>
  return <div className="space-y-5">
    <PageHeader back={{ to: '/app', label: 'Semua sesi' }} title={<span className="break-words">{page.title}</span>} description={[page.name, page.room, range(page.starts_at, page.until)].filter(Boolean).join(' · ')} actions={closed ? <Badge variant="secondary">Sesi berakhir</Badge> : page.phase === 'coming' ? <Badge variant="outline">Belum dibuka</Badge> : <>
      <Button variant="outline" onClick={() => setDialog('message')}><Megaphone />Pesan ke semua</Button>
      {page.paused ? <Button onClick={() => void act('pause', { on: false }, 'Sesi dilanjutkan.')}><Play />Lanjutkan sesi</Button> : <Button variant="outline" onClick={() => void act('pause', { on: true }, 'Sesi dijeda.')}><Pause />Jeda sesi</Button>}
      {page.owner && <Button variant="outline" onClick={() => setDialog('close')}><Square />Tutup sesi</Button>}</>} />
    {!connected && <p role="status" className="flex items-center gap-2 rounded-lg bg-warning/10 px-4 py-3 text-sm"><WifiOff className="size-4 shrink-0 text-warning" />Menghubungkan. Daftar ini mungkin belum yang terbaru.</p>}
    {page.paused && <p className="flex items-center gap-2 rounded-lg bg-warning/10 px-4 py-3 text-sm"><Pause className="size-4 shrink-0 text-warning" />Sesi dijeda. Semua waktu berhenti dan soal disembunyikan.</p>}
    <div className="flex flex-wrap gap-2" role="group" aria-label="Saring menurut status"><Pick on={!filter} onClick={() => setFilter(null)}>Semua <b className="tabular-nums">{list.length}</b></Pick>
      {ORDER.map(status => { const { icon: Icon, label } = STATUS[status], n = count(status); return <Pick key={status} on={filter === status} alert={status === 'locked' && n > 0} onClick={() => setFilter(filter === status ? null : status)}><Icon />{label} <b className="tabular-nums">{n}</b></Pick> })}</div>
    <div className="flex flex-wrap items-center gap-2"><Input className="max-w-xs bg-card" placeholder="Cari nama atau nomor" aria-label="Cari nama atau nomor" value={query} onChange={event => setQuery(event.target.value)} /><Button asChild variant="outline"><Link to={`/app/pengawasan/${page.id}/hadir`}><Printer />Daftar hadir</Link></Button>
      <span className="flex items-center gap-2 text-sm sm:ml-auto">{page.token === null ? page.entry === 'open' && !closed && <Button variant="outline" size="sm" onClick={() => void copyText(linkOf(page.code), 'Tautan disalin.')}>Salin tautan</Button> : !closed && <><span className="text-muted-foreground">Token</span>{token
        ? <><b className="rounded-md bg-muted px-2 py-1 font-mono text-base tracking-widest">{page.token}</b><Button variant="ghost" size="sm" onClick={() => setToken(false)}>Sembunyikan</Button><Button variant="ghost" size="sm" onClick={() => void act('token', {}, 'Token diganti. Yang sudah mulai tidak terganggu.')}><RefreshCw />Ganti</Button></>
        : <Button variant="outline" size="sm" onClick={() => setToken(true)}><Eye />Tampilkan</Button>}</>}</span></div>
    {!list.length ? <EmptyState icon={MonitorPlay} title={`Belum ada ${who.toLowerCase()}.`} description={page.entry === 'open' ? 'Yang membuka tautan dan mulai mengerjakan muncul di sini.' : `Pilih ${who.toLowerCase()} untuk sesi ini di halaman ujiannya.`} /> : <div className="overflow-hidden rounded-xl border bg-card"><Table>
      <TableHeader><TableRow><TableHead className="pl-4">{who}</TableHead><TableHead>Status</TableHead><TableHead className="hidden sm:table-cell">Dijawab</TableHead><TableHead className="hidden text-right sm:table-cell">Sisa waktu</TableHead><TableHead className="hidden text-right md:table-cell">Pelanggaran</TableHead><TableHead className="hidden sm:table-cell"><span className="sr-only">Tindakan</span></TableHead></TableRow></TableHeader>
      <TableBody>{found.map(seen => { const { row } = seen, { icon: Icon, label, tone } = STATUS[seen.status]; return <TableRow key={seen.key} className="cursor-pointer" onClick={() => setShown(seen.key)}>
        <TableCell className="pl-4 whitespace-normal"><button type="button" className="rounded text-left font-medium break-words outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">{seen.name}</button><div className="text-xs text-muted-foreground">{[seen.number, seen.group].filter(Boolean).join(' · ')}</div>{row && <div className="text-xs text-muted-foreground tabular-nums sm:hidden">{row.answered}/{page.total} dijawab{row.status !== 'submitted' && ` · ${left(seen)}`}</div>}</TableCell>
        <TableCell><Badge className={tone}><Icon />{label}</Badge>{!!row?.violations && <div className="mt-1 text-xs text-warning md:hidden">{row.violations} pelanggaran</div>}<div className="mt-1.5 empty:hidden sm:hidden">{unlock(seen)}</div></TableCell>
        <TableCell className="hidden sm:table-cell">{row ? <div className="flex items-center gap-2"><div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${page.total ? row.answered / page.total * 100 : 0}%` }} /></div><span className="tabular-nums">{row.answered}/{page.total}</span></div> : '–'}</TableCell>
        <TableCell className="hidden text-right tabular-nums sm:table-cell">{left(seen)}</TableCell><TableCell className={cn('hidden text-right tabular-nums md:table-cell', row?.violations && 'font-medium text-warning')}>{row ? row.violations : '–'}</TableCell><TableCell className="hidden pr-3 text-right sm:table-cell">{unlock(seen)}</TableCell></TableRow> })}
        {!found.length && <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">Tidak ada {who.toLowerCase()} yang cocok.</TableCell></TableRow>}</TableBody></Table></div>}
    <Log rows={page.log} time={time} />
    <p className="text-xs text-muted-foreground">Pelanggaran berarti halaman ujian ditinggalkan. Aplikasi tidak bisa melihat HP kedua atau orang lain di ruangan.</p>
    <PersonSheet page={page} person={person} left={person ? left(person) : ''} path={path} onClose={() => setShown(null)} />
    {dialog === 'message' && <Message path={path} to={null} name="" onClose={() => setDialog(null)} />}
    <ConfirmDialog open={dialog === 'close'} onOpenChange={open => { if (!open) setDialog(null) }} destructive title="Tutup sesi?" description={`${working ? `${working} pengerjaan yang masih berjalan dikumpulkan sekarang.` : 'Tidak ada yang sedang mengerjakan.'} Sesi yang ditutup tidak bisa dibuka lagi.`} confirmLabel="Tutup sesi" onConfirm={async () => { await request(`${path}/close`, 'POST', {}); toast.success('Sesi ditutup.') }} />
  </div>
}
const Pick = ({ on, alert, onClick, children }: { on: boolean; alert?: boolean; onClick: () => void; children: ReactNode }) => <Button variant={on ? 'secondary' : 'outline'} size="sm" className={cn('h-9', alert && 'border-destructive text-destructive')} aria-pressed={on} onClick={onClick}>{children}</Button>

const saysOf = ({ action, detail }: LogRow) => ({ unlock: 'Kunci dibuka', reset: 'Perangkat direset', extra: `Waktu ditambah ${detail} menit`, submit: 'Jawaban dikumpulkan oleh pengawas', message: `Pesan: ${detail}`, pause: 'Sesi dijeda', resume: 'Sesi dilanjutkan', token: 'Token diganti', close: 'Sesi ditutup' }[action] ?? action)
function Log({ rows, time }: { rows: LogRow[]; time: (iso: string) => string }) {
  return <details className="rounded-xl border bg-card"><summary className="cursor-pointer rounded-xl p-4 font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">Catatan sesi</summary>{rows.length ? <ul className="divide-y border-t">{rows.map(row => <li key={row.id} className="flex gap-3 px-4 py-2 text-sm"><span className="text-muted-foreground tabular-nums">{time(row.created_at)}</span><span className="min-w-0 break-words"><b className="font-medium">{row.whom || 'Semua'}</b> · {saysOf(row)}<span className="block text-xs text-muted-foreground">oleh {row.who || 'akun yang dihapus'}</span></span></li>)}</ul> : <p className="border-t p-4 text-sm text-muted-foreground">Belum ada tindakan pengawas.</p>}</details>
}
