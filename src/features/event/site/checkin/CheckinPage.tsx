/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { BarChart3, CheckCircle2, LogOut, ScanLine, Search, ShieldAlert, TriangleAlert, UserCheck, UserMinus, WifiOff, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { ATTENDEE_STATUS_LABELS, CHECKIN_STATE_LABELS, type CheckinApp, type CheckinAttendee, type CheckinStats, type ScanResult } from '../../contract'
import { formatDay, formatRange, formatTime, fromNow } from '../../format'
import { beep, checkinApi, CheckinError, listCode, saveToken, useLiveList } from './api'
import { Scanner } from './Scanner'

type Gate = { list: string; event: string }

/** `/checkin/:code`: the check-in app of one list (SPEC: "Daftar check-in"). Phone-first. */
export function CheckinPage() {
  const code = useMemo(listCode, [])
  const [app, setApp] = useState<CheckinApp | null>(null)
  const [gate, setGate] = useState<Gate | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    checkinApi<CheckinApp>(code, '').then((data) => { setApp(data); setGate(null) }).catch((failure: CheckinError) => {
      if (failure.status === 401) { saveToken(code, ''); setApp(null); setGate(failure.data.gate as Gate) }
      else setError(failure.message)
    })
  }, [code])
  useEffect(load, [load])

  if (error) return <div className="mx-auto max-w-md space-y-2 rounded-xl border bg-background p-8 text-center"><h1 className="text-xl font-semibold">Check-in tidak tersedia</h1><p className="text-sm text-muted-foreground">{error}</p></div>
  if (gate) return <SignIn code={code} gate={gate} onSignedIn={load} />
  if (!app) return <div className="mx-auto max-w-xl space-y-4"><Skeleton className="h-16 w-full" /><Skeleton className="aspect-square w-full" /></div>
  return <Workspace code={code} app={app} onDenied={load} />
}

/** Staff without an account: the six-digit access code from the organizer, and an optional name for the history. */
function SignIn({ code, gate, onSignedIn }: { code: string; gate: Gate; onSignedIn: () => void }) {
  const [accessCode, setAccessCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { const { token } = await checkinApi<{ token: string }>(code, '/masuk', 'POST', { code: accessCode, name }); saveToken(code, token); onSignedIn() }
    catch (failure) { toast.error((failure as Error).message); setAccessCode('') }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="mx-auto max-w-sm space-y-5 rounded-xl border bg-background p-6">
    <div className="space-y-1 text-center"><ScanLine className="mx-auto size-8 text-primary" /><h1 className="text-xl font-semibold">{gate.list}</h1><p className="text-sm text-muted-foreground">{gate.event}</p></div>
    <div className="space-y-2"><Label htmlFor="access-code">Kode akses</Label>
      <Input id="access-code" required autoFocus inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" placeholder="6 angka dari penyelenggara"
        className="text-center font-mono text-2xl tracking-[0.4em] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal" value={accessCode} onChange={(e) => setAccessCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></div>
    <div className="space-y-2"><Label htmlFor="staff-name">Nama Anda (opsional)</Label>
      <Input id="staff-name" maxLength={60} placeholder="Tercatat di riwayat check-in" value={name} onChange={(e) => setName(e.target.value)} /></div>
    <Button type="submit" className="w-full" disabled={busy || accessCode.length !== 6}>Mulai check-in</Button>
    <p className="text-center text-sm text-muted-foreground">Punya akun? <a className="underline" href={`/login?next=${encodeURIComponent(location.pathname)}`}>Masuk dengan akun</a></p>
  </form>
}

type Tab = 'pindai' | 'cari' | 'statistik'
const TABS: { id: Tab; label: string; icon: typeof ScanLine }[] = [{ id: 'pindai', label: 'Pindai', icon: ScanLine }, { id: 'cari', label: 'Cari', icon: Search }, { id: 'statistik', label: 'Statistik', icon: BarChart3 }]
const soundOn = () => { try { return localStorage.getItem('checkin-sound') !== 'off' } catch { return true } }

function Workspace({ code, app, onDenied }: { code: string; app: CheckinApp; onDenied: () => void }) {
  const [tab, setTab] = useState<Tab>('pindai')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [sound, setSound] = useState(soundOn)
  const [tick, setTick] = useState(0)
  const live = useLiveList(code, true, useCallback(() => setTick((t) => t + 1), []))
  const tz = app.event.timezone

  /** Any request that comes back 401 means the code was reset: back to the sign-in screen. */
  const call = useCallback(async <T,>(path: string, method = 'GET', body?: unknown): Promise<T | null> => {
    try { return await checkinApi<T>(code, path, method, body) }
    catch (failure) {
      if (failure instanceof CheckinError && failure.status === 401) { onDenied(); return null }
      toast.error((failure as Error).message)
      return null
    }
  }, [code, onDenied])

  const show = useCallback((scan: ScanResult) => {
    setResult(scan)
    if (soundOn()) beep(scan.result === 'in' || scan.result === 'out' ? 'ok' : scan.result === 'already' ? 'warn' : 'error')
  }, [])
  async function onCode(ticket: string) {
    if (result) return
    const scan = await call<ScanResult>('/pindai', 'POST', { code: ticket })
    if (scan) show(scan)
  }
  function toggleSound(on: boolean) { setSound(on); try { localStorage.setItem('checkin-sound', on ? 'on' : 'off') } catch { /* private mode */ } }
  function signOut() { saveToken(code, ''); onDenied() }

  return <div className="mx-auto max-w-xl space-y-4">
    {!live && <div role="status" className="flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-sm text-white"><WifiOff className="size-4 shrink-0" />Koneksi terputus. Hasil pindaian mungkin tidak tersimpan sampai tersambung lagi.</div>}
    <header className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{app.list.name}</h1><p className="truncate text-sm text-muted-foreground">{app.event.title}</p></div>
        <div className="flex shrink-0 items-center gap-2">
          {app.list.state !== 'active' && <Badge variant="warning">{CHECKIN_STATE_LABELS[app.list.state]}</Badge>}
          {!app.staff && <Button variant="ghost" size="sm" onClick={signOut} aria-label="Keluar dari check-in"><LogOut /></Button>}
        </div>
      </div>
      {app.list.description && <p className="rounded-lg bg-primary/5 p-3 text-sm">{app.list.description}</p>}
      {app.list.state === 'not_open' && app.list.opens_at && <p className="text-sm text-muted-foreground">Check-in dibuka {formatDay(app.list.opens_at, tz)}, {formatTime(app.list.opens_at, tz)}.</p>}
      <p className="text-xs text-muted-foreground">Masuk sebagai {app.actor}</p>
    </header>
    <nav className="grid grid-cols-3 rounded-lg border bg-background p-1" role="tablist" aria-label="Bagian check-in">
      {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
        className={cn('flex items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium', tab === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}>
        <t.icon className="size-4" />{t.label}
      </button>)}
    </nav>
    {tab === 'pindai' && <Scanner paused={result !== null} onCode={(c) => void onCode(c)} sound={sound} onSound={toggleSound} />}
    {tab === 'cari' && <SearchTab app={app} call={call} tick={tick} onResult={show} />}
    {tab === 'statistik' && <StatsTab app={app} call={call} tick={tick} />}
    {result && <ResultScreen result={result} app={app} onClose={() => setResult(null)} />}
  </div>
}

type Call = <T>(path: string, method?: string, body?: unknown) => Promise<T | null>

const RESULT_LOOK = {
  in: { title: 'Berhasil masuk', icon: CheckCircle2, className: 'bg-success' },
  out: { title: 'Check-out tercatat', icon: UserMinus, className: 'bg-primary' },
  already: { title: 'Sudah masuk', icon: TriangleAlert, className: 'bg-warning' },
  refused: { title: 'Tidak bisa masuk', icon: XCircle, className: 'bg-destructive' },
} as const

/** The full-screen answer after a scan: green, amber, or red. A tap (or Enter, for USB scanners) goes back to scanning. */
function ResultScreen({ result, app, onClose }: { result: ScanResult; app: CheckinApp; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); onClose() } }
    const timer = window.setTimeout(() => window.addEventListener('keydown', onKey), 300)
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onKey) }
  }, [onClose])
  const look = RESULT_LOOK[result.result]
  const a = result.attendee
  return <button type="button" onClick={onClose} aria-live="assertive" className={cn('fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-8 text-center text-white', look.className)}>
    <look.icon className="size-24" strokeWidth={1.5} />
    <p className="text-3xl font-bold">{look.title}</p>
    {a && <div className="space-y-1"><p className="text-2xl font-semibold">{a.name}</p><p className="text-lg opacity-90">{a.ticket}{app.event.kind === 'recurring' ? ` · ${formatDay(a.date_starts_at, app.event.timezone)}` : ''}</p>
      {a.order_code && <p className="opacity-80">Pesanan {a.order_code}{a.order_name && a.order_name !== a.name ? ` · ${a.order_name}` : ''}</p>}</div>}
    {result.result === 'already' && a?.checked_in_at ? <p className="text-lg">Masuk {fromNow(a.checked_in_at)} ({formatTime(a.checked_in_at, app.event.timezone)})</p>
      : result.result !== 'in' && result.result !== 'out' && <p className="max-w-sm text-lg">{result.message}</p>}
    {a?.notes && <p className="max-w-sm rounded-lg bg-black/20 px-4 py-2 text-sm">Catatan: {a.notes}</p>}
    <p className="mt-6 text-sm opacity-80">Ketuk untuk lanjut memindai</p>
  </button>
}

function SearchTab({ app, call, tick, onResult }: { app: CheckinApp; call: Call; tick: number; onResult: (scan: ScanResult) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<CheckinAttendee[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return }
    const timer = window.setTimeout(() => { void call<CheckinAttendee[]>(`/cari?q=${encodeURIComponent(q.trim())}`).then((r) => r && setResults(r)) }, 250)
    return () => window.clearTimeout(timer)
  }, [q, call, tick])
  async function act(attendee: CheckinAttendee, action: 'in' | 'out') {
    setBusy(attendee.id)
    const scan = await call<ScanResult>(`/peserta/${attendee.id}`, 'POST', { action })
    setBusy(null)
    if (!scan) return
    if (scan.result === 'refused' || scan.result === 'already') onResult(scan)
    else toast.success(`${attendee.name}: ${scan.result === 'in' ? 'masuk' : 'keluar'}.`)
    if (scan.attendee) setResults((list) => list?.map((x) => x.id === attendee.id ? scan.attendee! : x) ?? null)
  }
  const tz = app.event.timezone
  return <div className="space-y-3">
    <Input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama, email, WhatsApp, kode tiket, atau no. pesanan" aria-label="Cari peserta" />
    {results === null ? <p className="py-8 text-center text-sm text-muted-foreground">Ketik minimal 2 huruf untuk mencari.</p>
      : results.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada peserta yang cocok.</p>
        : <ul className="divide-y rounded-xl border bg-background">{results.map((a) => <li key={a.id} className="space-y-2 p-3">
          <div className="flex items-start gap-3">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
              <p className="font-medium">{a.name}</p>
              <p className="text-sm text-muted-foreground">{a.ticket} · <span className="font-mono">{a.code}</span>{app.event.kind === 'recurring' ? ` · ${formatDay(a.date_starts_at, tz)}` : ''}</p>
              {a.checked_in_at ? <p className="text-sm text-success">Masuk {formatTime(a.checked_in_at, tz)} ({fromNow(a.checked_in_at)})</p>
                : a.refusal ? <p className="flex items-center gap-1 text-sm text-destructive"><ShieldAlert className="size-3.5" />{a.refusal}</p> : null}
            </button>
            {a.checked_in_at
              ? <Button size="sm" variant="outline" disabled={busy === a.id} onClick={() => void act(a, 'out')}><UserMinus />Keluar</Button>
              : <Button size="sm" disabled={busy === a.id || a.refusal !== null} onClick={() => void act(a, 'in')}><UserCheck />Masuk</Button>}
          </div>
          {open === a.id && <dl className="grid gap-1 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Status</dt><dd>{ATTENDEE_STATUS_LABELS[a.status]}</dd></div>
            <div><dt className="text-muted-foreground">Jadwal</dt><dd>{formatDay(a.date_starts_at, tz)}, {formatTime(a.date_starts_at, tz)}</dd></div>
            {a.order_code !== undefined && <>
              <div><dt className="text-muted-foreground">Pesanan</dt><dd>{a.order_code} · {a.order_name}</dd></div>
              <div><dt className="text-muted-foreground">Kontak</dt><dd>{[a.email, a.phone && `+${a.phone}`].filter(Boolean).join(' · ') || '—'}</dd></div>
            </>}
            {a.notes && <div className="sm:col-span-2"><dt className="text-muted-foreground">Catatan</dt><dd className="whitespace-pre-line">{a.notes}</dd></div>}
            {a.answers?.map((answer, i) => <div key={i} className="sm:col-span-2"><dt className="text-muted-foreground">{answer.title}</dt><dd className="whitespace-pre-line">{answer.value}</dd></div>)}
          </dl>}
        </li>)}</ul>}
  </div>
}

/** The date a recurring list without its own date shows first: the one happening now, or the next. */
function currentDate(app: CheckinApp) {
  const now = Date.now()
  return app.dates.find((d) => Date.parse(d.ends_at) + 6 * 3_600_000 > now)?.id ?? null
}

function StatsTab({ app, call, tick }: { app: CheckinApp; call: Call; tick: number }) {
  const pickDate = app.event.kind === 'recurring' && app.list.date_id === null && app.dates.length > 1
  const [date, setDate] = useState<number | null>(() => pickDate ? currentDate(app) : null)
  const [stats, setStats] = useState<CheckinStats | null>(null)
  useEffect(() => { void call<CheckinStats>(`/statistik${date ? `?tanggal=${date}` : ''}`).then((s) => s && setStats(s)) }, [call, date, tick])
  const tz = app.event.timezone
  const percent = stats && stats.total ? Math.round((stats.checked_in / stats.total) * 100) : 0
  const peak = Math.max(1, ...(stats?.per_minute ?? []))
  const lastTen = stats ? stats.per_minute.slice(-10).reduce((a, b) => a + b, 0) : 0

  return <div className="space-y-4">
    {pickDate && <Select value={date === null ? 'all' : String(date)} onValueChange={(v) => setDate(v === 'all' ? null : Number(v))}>
      <SelectTrigger className="w-full" aria-label="Jadwal"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="all">Semua jadwal</SelectItem>{app.dates.map((d) => <SelectItem key={d.id} value={String(d.id)}>{formatRange(d.starts_at, d.ends_at, tz)}{d.label ? ` · ${d.label}` : ''}</SelectItem>)}</SelectContent>
    </Select>}
    {!stats ? <Skeleton className="h-40 w-full" /> : <>
      <section className="space-y-2 rounded-xl border bg-background p-5 text-center">
        <p className="text-4xl font-bold tabular-nums">{stats.checked_in} <span className="text-2xl font-normal text-muted-foreground">/ {stats.total}</span></p>
        <p className="text-sm text-muted-foreground">sudah masuk ({percent}%)</p>
        <div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-success transition-all" style={{ width: `${percent}%` }} /></div>
      </section>
      {stats.tickets.length > 1 && <section className="space-y-2 rounded-xl border bg-background p-4">
        <h2 className="text-sm font-semibold">Per jenis tiket</h2>
        {stats.tickets.map((t) => <div key={t.id} className="space-y-1">
          <div className="flex justify-between text-sm"><span>{t.name}</span><span className="tabular-nums">{t.checked_in} / {t.total}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${t.total ? (t.checked_in / t.total) * 100 : 0}%` }} /></div>
        </div>)}
      </section>}
      <section className="space-y-2 rounded-xl border bg-background p-4">
        <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">30 menit terakhir</h2><p className="text-sm text-muted-foreground">{lastTen} masuk dalam 10 menit</p></div>
        <div className="flex h-16 items-end gap-0.5" role="img" aria-label={`Check-in per menit selama 30 menit terakhir, terbanyak ${peak} per menit`}>
          {stats.per_minute.map((n, i) => <div key={i} className="flex-1 rounded-t bg-primary/70" style={{ height: `${(n / peak) * 100}%`, minHeight: n ? 2 : 0 }} />)}
        </div>
      </section>
      <section className="space-y-2 rounded-xl border bg-background p-4">
        <h2 className="text-sm font-semibold">Terakhir</h2>
        {stats.recent.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada yang check-in.</p>
          : <ul className="space-y-1.5 text-sm">{stats.recent.map((r, i) => <li key={i} className="flex justify-between gap-2">
            <span className="min-w-0 truncate">{r.action === 'in' ? '↘' : '↗'} {r.name} <span className="text-muted-foreground">· {r.ticket}</span></span>
            <span className="shrink-0 text-muted-foreground">{formatTime(r.at, tz)}</span>
          </li>)}</ul>}
      </section>
    </>}
  </div>
}
