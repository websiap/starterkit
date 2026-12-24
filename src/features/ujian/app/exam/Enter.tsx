/** @jsxImportSource react */
// Before the exam: number and PIN, the participant's sessions, and the page that says what is about to start (SPEC 8, 1–2).
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { usePublicSettings } from '@/ui/site'
import type { LinkInfo, MyResult, MySession } from '../../attempts'
import { countdown } from '../clock-text'
import { useClock } from '../words'
import { Refused, ask, messageOf } from './api'
import { number } from '../question/Review'
import { Big, ErrorLine, Loading, Page, Panel, fullScreen, go, leaveFullScreen } from './frame'

type Mine = { name: string; number: string; group: string; now: string; sessions: MySession[]; results: MyResult[] }

export function Front() {
  const [me, setMe] = useState<Mine | null | undefined>(undefined), [error, setError] = useState('')
  const settings = usePublicSettings()
  const load = useCallback(() => ask<Mine>('me').then(mine => { setMe(mine); setError('') }, reason => { if (reason instanceof Refused) setMe(null); else setError(messageOf(reason)) }), [])
  useEffect(() => { void load() }, [load])
  if (me === undefined) return <Page>{error ? <Panel className="space-y-3"><ErrorLine>{error}</ErrorLine><Big variant="outline" onClick={() => void load()}>Coba lagi</Big></Panel> : <Loading />}</Page>
  if (me) return <Sessions me={me} reload={load} onOut={() => setMe(null)} />
  return <Page foot={<a href="/app" className="underline underline-offset-4 hover:text-foreground">Masuk sebagai pengelola</a>}>
    {settings['ujian.ready'] ? <Login onDone={() => void load()} /> : <Panel className="space-y-3"><h1 className="text-xl font-semibold">RuangUjian belum disiapkan</h1><p className="text-muted-foreground">Pengelola perlu masuk dan menyelesaikan pengaturan awal.</p><Big asChild><a href="/app">Siapkan sekarang</a></Big></Panel>}
  </Page>
}

export function Login({ onDone, title = 'Masuk untuk ujian' }: { onDone: () => void; title?: string }) {
  const [number, setNumber] = useState(''), [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await ask('login', 'POST', { number, pin }); onDone() } catch (reason) { setError(messageOf(reason)) } finally { setBusy(false) }
  }
  return <Panel><form className="space-y-4" onSubmit={submit}>
    <h1 className="text-xl font-semibold">{title}</h1>
    <div className="space-y-2"><Label htmlFor="number">Nomor peserta</Label><Input id="number" className="h-11 text-base md:text-base" required maxLength={30} value={number} onChange={event => setNumber(event.target.value)} autoComplete="username" autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></div>
    <div className="space-y-2"><Label htmlFor="pin">PIN</Label><Input id="pin" className="h-11 text-base tracking-widest md:text-base" required inputMode="numeric" pattern="\d{6}" title="6 angka" maxLength={6} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ''))} autoComplete="off" aria-describedby="pin-hint" /><p id="pin-hint" className="text-xs text-muted-foreground">6 angka di kartu ujian kamu.</p></div>
    <ErrorLine>{error}</ErrorLine>
    <Big type="submit" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</Big>
  </form></Panel>
}

function Sessions({ me, reload, onOut }: { me: Mine; reload: () => Promise<void>; onOut: () => void }) {
  const { range, day } = useClock(), [error, setError] = useState('')
  // After a proctor's reset this browser takes the attempt; otherwise it only makes sure that it has it.
  const resume = (id: number) => ask(`attempts/${id}/resume`, 'POST', {}).then(() => go(`/kerjakan?id=${id}`), reason => setError(messageOf(reason)))
  const status = (session: MySession) => session.attempt ? null : session.phase === 'coming' ? 'Belum dibuka' : session.triesLeft === 0 ? 'Sudah dikerjakan' : null
  return <Page>
    <div className="flex items-end justify-between gap-3"><div className="min-w-0"><h1 className="text-xl font-semibold break-words">Halo, {me.name}</h1><p className="text-sm text-muted-foreground">{[me.number, me.group].filter(Boolean).join(' · ')}</p></div>
      <Button variant="ghost" className="h-11" onClick={() => void ask('logout', 'POST', {}).then(onOut, onOut)}>Keluar</Button></div>
    <section className="space-y-2"><h2 className="text-sm font-medium text-muted-foreground">Ujian kamu</h2><ErrorLine>{error}</ErrorLine>
      {!me.sessions.length && <Panel className="space-y-3 text-center"><p>Belum ada ujian untuk kamu saat ini.</p><Button variant="outline" className="h-11" onClick={() => void reload()}>Periksa lagi</Button></Panel>}
      {me.sessions.map(session => <article key={session.code} className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold break-words">{session.title}</h3><p className="text-sm text-muted-foreground">{[session.session, session.room].filter(Boolean).join(' · ')}</p><p className="text-sm text-muted-foreground">{range(session.starts_at, session.ends_at)}</p></div>
          {status(session) && <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{status(session)}</span>}</div>
        {(session.attempt || session.triesLeft > 0) && <Big variant={session.phase === 'open' ? 'default' : 'outline'} onClick={() => session.attempt ? void resume(session.attempt) : go(`/u/${session.code}`)}>{session.attempt ? 'Lanjutkan' : session.phase === 'open' ? 'Mulai' : 'Lihat'}</Big>}
      </article>)}
    </section>
    {me.results.length > 0 && <section className="space-y-2"><h2 className="text-sm font-medium text-muted-foreground">Hasil</h2><ul className="divide-y rounded-xl border bg-card">{me.results.map(result => <li key={result.id}><button type="button" className="flex min-h-14 w-full items-center gap-3 p-4 text-left outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => go(`/kerjakan?id=${result.id}`)}>
      <span className="min-w-0 flex-1"><b className="block font-semibold break-words">{result.title}</b><span className="text-sm text-muted-foreground">{[result.subject, day(result.submitted_at)].filter(Boolean).join(' · ')}</span></span>
      <span className="shrink-0 text-right">{result.score === null ? <span className="text-sm text-muted-foreground">Menunggu koreksi</span> : <><b className="text-lg font-semibold tabular-nums">{number(result.score)}</b>{result.passed !== null && <span className="block text-xs text-muted-foreground">{result.passed ? 'Lulus' : 'Belum lulus'}</span>}</>}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" /></button></li>)}</ul></section>}
  </Page>
}

export function useNow(every = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), every); return () => clearInterval(timer) }, [every])
  return now
}

/** `/u/<code>`: one session, by its link or from the participant's own list. */
export function Link({ code }: { code: string }) {
  const [info, setInfo] = useState<LinkInfo | null>(null), [refused, setRefused] = useState<{ message: string; code: string } | null>(null), [skew, setSkew] = useState(0)
  const load = useCallback(() => ask<LinkInfo>(`link/${encodeURIComponent(code)}`).then(found => { setInfo(found); setSkew(Date.parse(found.now) - Date.now()); setRefused(null) },
    reason => { setInfo(null); setRefused({ message: messageOf(reason), code: reason instanceof Refused ? reason.code : 'offline' }) }), [code])
  useEffect(() => { void load() }, [load])
  if (refused?.code === 'login') return <Page><Login onDone={() => void load()} /></Page>
  if (refused) return <Page><Panel className="space-y-3"><h1 className="text-xl font-semibold">Tidak bisa dibuka</h1><p className="text-muted-foreground">{refused.code === 'offline' ? refused.message : 'Sesi ini tidak ada, atau kamu tidak terdaftar di dalamnya. Periksa lagi tautannya, atau tanyakan kepada pengawas.'}</p>
    {refused.code === 'offline' ? <Big variant="outline" onClick={() => void load()}>Coba lagi</Big> : <Big variant="outline" onClick={() => go('/')}>Ke halaman masuk</Big>}</Panel></Page>
  return info ? <Confirm info={info} skew={skew} reload={load} /> : <Page><Loading /></Page>
}

function Confirm({ info, skew, reload }: { info: LinkInfo; skew: number; reload: () => Promise<void> }) {
  const now = useNow() + skew, starts = Date.parse(info.starts_at), ends = Date.parse(info.ends_at), { range, time } = useClock()
  const [name, setName] = useState(''), [group, setGroup] = useState(''), [token, setToken] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const back = info.entry === 'registered' ? <Big type="button" variant="ghost" onClick={() => go('/')}>Kembali</Big> : null
  const coming = now < starts, done = info.phase === 'done' || now >= ends, open = info.entry === 'open'
  const minutes = Math.floor(Math.max(0, Math.min(info.minutes * 60_000, ends - Math.max(now, starts))) / 60_000)
  async function start(event?: FormEvent) {
    event?.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    if (info.rules.watch && info.rules.full) fullScreen()
    try { const { id } = await ask<{ id: number }>(`link/${info.code}/start`, 'POST', { name, group, token }); go(`/kerjakan?id=${id}`, true) }
    catch (reason) { leaveFullScreen(); setError(messageOf(reason)); setBusy(false); if (reason instanceof Refused && ['done', 'login'].includes(reason.code)) void reload() }
  }
  const head = <div>{info.name && <p className="text-sm text-muted-foreground">{info.name}</p>}<h1 className="text-xl font-semibold break-words">{info.title}</h1><p className="text-sm text-muted-foreground">{[info.subject, info.session, info.room].filter(Boolean).join(' · ')}</p><p className="text-sm text-muted-foreground">{range(info.starts_at, info.ends_at)}</p></div>
  if (info.attempt) return <Page><Panel className="space-y-4">{head}<p>Ujian ini sudah kamu mulai. Waktunya terus berjalan.</p><ErrorLine>{error}</ErrorLine><Big disabled={busy} onClick={() => void start()}>Lanjutkan</Big>{back}</Panel></Page>
  if (done) return <Page><Panel className="space-y-4">{head}<p className="font-medium">Sesi ini sudah berakhir.</p>{info.results.map(result => <Big key={result.id} onClick={() => go(`/kerjakan?id=${result.id}`)}>Lihat hasil {result.name}</Big>)}{back}</Panel></Page>
  if (info.triesLeft === 0) return <Page><Panel className="space-y-4">{head}<p className="font-medium">Kesempatan mengerjakan ujian ini sudah habis.</p>{back}</Panel></Page>
  const { watch, full, lock, least } = info.rules
  return <Page><Panel><form className="space-y-5" onSubmit={start}>
    {head}
    <dl className="grid grid-cols-2 gap-3 text-sm"><div className="rounded-lg bg-muted p-3"><dt className="text-muted-foreground">Waktu kamu</dt><dd className="text-lg font-semibold">{minutes} menit</dd></div><div className="rounded-lg bg-muted p-3"><dt className="text-muted-foreground">Jumlah soal</dt><dd className="text-lg font-semibold">{info.questions}</dd></div></dl>
    {minutes < info.minutes && <p className="text-sm">Durasi ujian {info.minutes} menit, tetapi sesi berakhir pukul {time(info.ends_at)}.</p>}
    <div className="space-y-2 text-sm"><h2 className="font-medium">Sebelum mulai</h2><ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
      {watch && <li>Tetap di halaman ini. Membuka aplikasi atau tab lain{full ? ' dan keluar dari layar penuh' : ''} dicatat sebagai pelanggaran.</li>}
      {watch && lock > 0 && <li>Setelah {lock} pelanggaran, ujian terkunci dan waktu tetap berjalan sampai pengawas membukanya.</li>}
      <li>Jawaban disimpan otomatis. Kalau koneksi putus, terus kerjakan saja.</li>
      {least > 0 && <li>Jawaban baru bisa dikumpulkan setelah {least} menit.</li>}
      {info.triesLeft !== null && info.triesLeft > 1 && <li>Kamu masih punya {info.triesLeft} kesempatan mengerjakan.</li>}
    </ul></div>
    {coming ? <div className="space-y-1 rounded-lg bg-muted p-4 text-center"><p className="text-sm text-muted-foreground">Dibuka dalam</p><p className="text-3xl font-semibold tabular-nums" role="timer">{countdown(starts - now)}</p></div>
      : info.paused ? <><p className="font-medium">Ujian dijeda oleh pengawas.</p><Big type="button" variant="outline" onClick={() => void reload()}>Periksa lagi</Big></> : <>
      {open && <div className="space-y-2"><Label htmlFor="name">Nama lengkap</Label><Input id="name" className="h-11 text-base md:text-base" required minLength={2} maxLength={100} value={name} onChange={event => setName(event.target.value)} autoComplete="name" /></div>}
      {info.askGroup && <div className="space-y-2"><Label htmlFor="group">{info.askGroup}</Label><Input id="group" className="h-11 text-base md:text-base" required maxLength={60} value={group} onChange={event => setGroup(event.target.value)} autoComplete="off" /></div>}
      {info.needsToken && <div className="space-y-2"><Label htmlFor="token">Token</Label><Input id="token" className="h-11 text-base tracking-widest uppercase md:text-base" required maxLength={12} value={token} onChange={event => setToken(event.target.value)} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-describedby="token-hint" /><p id="token-hint" className="text-xs text-muted-foreground">Dibacakan oleh pengawas.</p></div>}
      <ErrorLine>{error}</ErrorLine>
      <Big type="submit" disabled={busy}>{busy ? 'Menyiapkan soal…' : 'Mulai kerjakan'}</Big>
    </>}
    {back}
  </form></Panel>
  {open && !done && <details className="rounded-xl border bg-card p-4 text-sm"><summary className="min-h-6 cursor-pointer font-medium">Pindah dari perangkat lain</summary><div className="pt-3"><Resume path={`link/${info.code}/resume`} onDone={id => go(`/kerjakan?id=${id}`, true)} /></div></details>}</Page>
}

/** The 6 digits a proctor reads out after a reset. */
export function Resume({ path, onDone }: { path: string; onDone: (id: number) => void }) {
  const [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return <form className="space-y-3 text-left" onSubmit={event => { event.preventDefault(); if (busy) return; setBusy(true); setError(''); void ask<{ id: number }>(path, 'POST', { code }).then(({ id }) => onDone(id), reason => { setError(messageOf(reason)); setBusy(false) }) }}>
    <div className="space-y-2"><Label htmlFor="resume-code">Kode dari pengawas</Label><Input id="resume-code" className="h-11 text-base tracking-widest md:text-base" required inputMode="numeric" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} autoComplete="off" /><p className="text-xs text-muted-foreground">6 angka. Pengawas mendapatkannya setelah mereset perangkat.</p></div>
    <ErrorLine>{error}</ErrorLine><Big type="submit" disabled={busy || code.length !== 6}>Lanjutkan ujian</Big></form>
}
