/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { RESUME_MS, TERMINAL_CLOSE, type Reauth, type ResumableSession, type ServerDetail, type TerminalEvent } from '@/features/servers/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PasswordInput } from '@/ui/PasswordInput'
import { RequestError, request } from '@/ui/shared'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'
import { formatDateTime } from './format'

type Phase = { name: 'checking' } | { name: 'choosing'; sessions: ResumableSession[] } | { name: 'reauth' } | { name: 'connecting' } | { name: 'open' } | { name: 'waiting' } | { name: 'resuming' } | { name: 'ended'; message: string }

const PING_MS = 15_000
/** A connection that does not answer a ping (or open) within this time is dead, even if the browser has not noticed. */
const ANSWER_MS = 10_000
const MAX_RETRY_MS = 10_000

/** The running session of this tab, so a reload comes back to it. */
const storageKey = (serverId: string | undefined) => `terminal:${serverId}`

/** Why the relay closed the terminal, for the user. */
function endMessage(code: number, exit: number | null, exitReason: string | null): string {
  if (exitReason) return exitReason
  if (exit !== null) return exit === 0 ? 'Sesi selesai.' : `Shell berhenti dengan kode ${exit}.`
  switch (code) {
    case TERMINAL_CLOSE.forced: return 'Sesi ditutup oleh admin.'
    case TERMINAL_CLOSE.idle: return 'Sesi ditutup karena tidak ada ketikan terlalu lama.'
    case TERMINAL_CLOSE.max: return 'Sesi ditutup karena mencapai batas lama sesi.'
    case TERMINAL_CLOSE.agentLost: return 'Koneksi ke agent di server terputus.'
    case TERMINAL_CLOSE.takenOver: return 'Sesi dilanjutkan di tab lain.'
    case TERMINAL_CLOSE.gone: return 'Sesi sudah berakhir di server.'
    case TERMINAL_CLOSE.revoked: return 'Sesi ditutup karena Anda sudah keluar atau akses Anda berubah.'
    default: return 'Koneksi terminal terputus.'
  }
}

/** Keys a phone keyboard lacks. Ctrl and Alt apply to the next key typed. */
const KEYS: { label: string; data?: string; modifier?: 'ctrl' | 'alt' }[] = [
  { label: 'Esc', data: '\x1b' }, { label: 'Tab', data: '\t' }, { label: 'Ctrl', modifier: 'ctrl' }, { label: 'Alt', modifier: 'alt' },
  { label: '←', data: '\x1b[D' }, { label: '↑', data: '\x1b[A' }, { label: '↓', data: '\x1b[B' }, { label: '→', data: '\x1b[C' },
  { label: '|', data: '|' }, { label: '~', data: '~' }, { label: '/', data: '/' }, { label: '-', data: '-' },
]

/** Ctrl+letter is the letter's position in the alphabet (Ctrl+C is 3). */
const withCtrl = (data: string) => data.length === 1 && /[a-z@[\\\]^_]/i.test(data) ? String.fromCharCode(data.toUpperCase().charCodeAt(0) & 0x1f) : data

export default function TerminalPage() {
  const { id } = useParams()
  const { data } = useQuery<ServerDetail>({ queryKey: [`/api/servers/${id}`] })
  const mobile = useIsMobile()
  const holder = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const socket = useRef<WebSocket | null>(null)
  /** The running session: `received` output bytes shown so far (null: unknown, after a reload), `lostAt` while disconnected. */
  const session = useRef<{ id: number; received: number | null; lostAt: number | null; retries: number } | null>(null)
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Checks now whether the open connection still answers. */
  const probe = useRef<() => void>(() => {})
  /** While missed output is replayed: xterm answers queries found in it, which must not reach the shell again. */
  const muted = useRef(false)
  /** The server lost its connection to the app: input is not sent until it is back. */
  const away = useRef(false)
  const mounted = useRef(false)
  const modifier = useRef<'ctrl' | 'alt' | null>(null)
  const [activeModifier, setActiveModifier] = useState<'ctrl' | 'alt' | null>(null)
  const [phase, setPhase] = useState<Phase>({ name: 'checking' })
  const [sessionAccount, setSessionAccount] = useState<string | null>(null)

  const send = useCallback((data: string) => {
    if (muted.current || away.current || socket.current?.readyState !== WebSocket.OPEN) return
    let input = data
    if (modifier.current === 'ctrl') input = withCtrl(data)
    else if (modifier.current === 'alt') input = '\x1b' + data
    modifier.current = null
    setActiveModifier(null)
    socket.current.send(new TextEncoder().encode(input))
  }, [])

  // The terminal itself, once.
  useEffect(() => {
    const terminal = new Terminal({ cursorBlink: true, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 14, theme: { background: '#0b0b0c' } })
    const addon = new FitAddon()
    terminal.loadAddon(addon)
    terminal.open(holder.current!)
    addon.fit()
    terminal.onData(send)
    term.current = terminal
    fit.current = addon
    const observer = new ResizeObserver(() => {
      addon.fit()
      if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ t: 'resize', cols: terminal.cols, rows: terminal.rows }))
    })
    observer.observe(holder.current!)
    return () => { observer.disconnect(); terminal.dispose() }
  }, [send])

  const finish = useCallback((message: string) => {
    session.current = null
    sessionStorage.removeItem(storageKey(id))
    setPhase({ name: 'ended', message })
  }, [id])

  /** Opens the socket of `session`: a new one, or (`resume`) the running one after a lost connection or a reload. */
  const attach = useCallback((resume: boolean, onGone?: () => void) => {
    const terminal = term.current!
    const current = session.current!
    fit.current!.fit()
    const url = new URL(`/api/servers/${id}/terminal`, location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const params = new URLSearchParams({ session: String(current.id), cols: String(terminal.cols), rows: String(terminal.rows) })
    if (resume) params.set('resume', '1')
    if (resume && current.received !== null) params.set('received', String(current.received))
    url.search = params.toString()
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    socket.current = ws
    muted.current = resume
    let exit: number | null = null
    let exitReason: string | null = null
    let opened = false
    let replaying = false
    let answer: ReturnType<typeof setTimeout> | undefined
    const answered = () => { clearTimeout(answer); answer = undefined }
    const expectAnswer = () => { answer ??= setTimeout(() => lost(), ANSWER_MS) }
    const ping = () => { if (ws.readyState === WebSocket.OPEN) { ws.send('ping'); expectAnswer() } }
    const pinger = setInterval(ping, PING_MS)
    const release = () => { clearInterval(pinger); answered(); if (socket.current === ws) socket.current = null }

    /** The connection is gone but the session is not: come back to it, until the relay would have given up on us. */
    const lost = () => {
      if (socket.current !== ws) return
      release()
      ws.close(4000)
      if (!opened && !resume) return finish('Tidak bisa membuka terminal. Pastikan server online, lalu coba lagi.')
      current.lostAt ??= Date.now()
      if (Date.now() - current.lostAt > RESUME_MS) return finish('Koneksi terputus terlalu lama. Sesi sudah berakhir.')
      setPhase({ name: 'resuming' })
      retry.current = setTimeout(() => { retry.current = undefined; attach(true, onGone) }, Math.min(1000 * 2 ** current.retries++, MAX_RETRY_MS))
    }
    const connected = () => {
      away.current = false
      current.lostAt = null
      current.retries = 0
      terminal.focus()
      setPhase({ name: 'open' })
    }

    expectAnswer()
    probe.current = ping
    ws.onopen = () => {
      answered()
      opened = true
      if (!resume) { terminal.reset(); connected() }
    }
    ws.onmessage = (event) => {
      if (socket.current !== ws) return
      answered()
      if (typeof event.data !== 'string') {
        const bytes = new Uint8Array(event.data as ArrayBuffer)
        current.received = (current.received ?? 0) + bytes.length
        if (!replaying) return terminal.write(bytes)
        replaying = false
        return terminal.write(bytes, () => { if (socket.current === ws) muted.current = false })
      }
      if (event.data === 'pong') return
      let message: TerminalEvent
      try { message = JSON.parse(event.data) as TerminalEvent } catch { return }
      if (message.t === 'exit') { exit = message.code; exitReason = message.reason ?? null }
      else if (message.t === 'agent') {
        away.current = !message.connected
        setPhase(message.connected ? { name: 'open' } : { name: 'waiting' })
      }
      else if (message.t === 'resumed') {
        if (message.reset) terminal.reset()
        current.received = message.at
        replaying = message.replay > 0
        muted.current = replaying
        connected()
      }
    }
    ws.onclose = (event) => {
      clearInterval(pinger)
      answered()
      if (socket.current !== ws) return
      const final = exit !== null || event.code === 1000 || (Object.values(TERMINAL_CLOSE) as number[]).includes(event.code)
      if (!final) return lost()
      release()
      if (event.code === TERMINAL_CLOSE.gone && onGone) { session.current = null; sessionStorage.removeItem(storageKey(id)); return onGone() }
      finish(endMessage(event.code, exit, exitReason))
    }
  }, [id, finish])

  const connect = useCallback(async () => {
    setPhase({ name: 'connecting' })
    let sessionId: number
    try {
      const created = await request<{ id: number; linux_user: string }>(`/api/servers/${id}/sessions`, 'POST')
      sessionId = created.id
      setSessionAccount(created.linux_user)
    } catch (error) {
      if (error instanceof RequestError && (error.data as { code?: string } | null)?.code === 'reauth') return setPhase({ name: 'reauth' })
      return setPhase({ name: 'ended', message: error instanceof Error ? error.message : 'Gagal membuka terminal.' })
    }
    if (!mounted.current) return
    session.current = { id: sessionId, received: 0, lostAt: null, retries: 0 }
    sessionStorage.setItem(storageKey(id), String(sessionId))
    attach(false)
  }, [id, attach])

  /** Opens a new session, asking for the password first when this login session has not confirmed it recently. */
  const openNew = useCallback(async () => {
    setPhase({ name: 'checking' })
    try {
      const reauth = await request<Reauth>('/api/servers/reauth')
      if (!mounted.current) return
      if (reauth.until) void connect()
      else setPhase({ name: 'reauth' })
    } catch (error) {
      if (mounted.current) setPhase({ name: 'ended', message: error instanceof Error ? error.message : 'Gagal memuat.' })
    }
  }, [connect])

  /** Offers this login session's running terminals on the server, or opens a new one when there are none. */
  const start = useCallback(async () => {
    setPhase({ name: 'checking' })
    // Without the list a new session is still possible: that step shows its own errors.
    const sessions = await request<ResumableSession[]>(`/api/servers/${id}/resumable`).catch(() => [])
    if (!mounted.current) return
    if (sessions.length) setPhase({ name: 'choosing', sessions })
    else void openNew()
  }, [id, openNew])

  /** Comes back to a running session this page shows nothing of yet. */
  const resume = useCallback((sessionId: number, linuxUser?: string) => {
    if (linuxUser) setSessionAccount(linuxUser)
    session.current = { id: sessionId, received: null, lostAt: null, retries: 0 }
    sessionStorage.setItem(storageKey(id), String(sessionId))
    setPhase({ name: 'resuming' })
    attach(true, () => void start())
  }, [id, attach, start])

  // Come back to the session this tab had before a reload; otherwise offer the running ones or open one.
  useEffect(() => {
    mounted.current = true
    const previous = Number(sessionStorage.getItem(storageKey(id)))
    if (previous) resume(previous)
    else void start()

    // Back online or back to this tab: retry at once, or check that the connection survived.
    const wake = () => {
      if (document.visibilityState === 'hidden') return
      if (retry.current === undefined) return probe.current()
      clearTimeout(retry.current)
      retry.current = undefined
      attach(true)
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      mounted.current = false
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      clearTimeout(retry.current)
      retry.current = undefined
      const ws = socket.current
      socket.current = null
      probe.current = () => {}
      // Leaving the page ends the session (1000). While disconnected that cannot be told: keep it, to resume on return.
      if (ws?.readyState === WebSocket.OPEN) sessionStorage.removeItem(storageKey(id))
      ws?.close(1000)
    }
  }, [id, attach, resume, start])

  // Leaving a connected terminal (the link or the browser's Back) stops its shell: ask first. Not for a reload or a
  // closed tab, which the session survives.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (phase.name === 'open' || phase.name === 'waiting') && currentLocation.pathname !== nextLocation.pathname)
  const leaving = useRef(false)
  const asking = blocker.state === 'blocked'
  useEffect(() => {
    if (asking) return () => { if (!leaving.current) term.current?.focus() } // the user stays: keep typing
  }, [asking])

  const status = phase.name === 'open' ? 'Tersambung' : phase.name === 'connecting' ? 'Menyambung…' : phase.name === 'resuming' ? 'Menyambung ulang…' : phase.name === 'waiting' ? 'Menunggu server…' : phase.name === 'ended' ? 'Terputus' : ''

  return <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0b0c] text-zinc-100">
    <div className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1.5">
      <Button variant="ghost" size="sm" className="text-zinc-100 hover:bg-zinc-800 hover:text-white" asChild>
        <Link to={`/app/servers/${id}`}><ArrowLeft />Kembali</Link>
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{data?.server.name ?? 'Terminal'} <span className="text-zinc-400">· {sessionAccount ?? data?.server.linux_user ?? '…'}</span></span>
      <span className={cn('text-xs', phase.name === 'open' ? 'text-emerald-400' : 'text-zinc-400')} role="status">{status}</span>
    </div>
    <div className="relative min-h-0 flex-1 p-1">
      <div ref={holder} className="h-full w-full" />
      {phase.name === 'waiting' && <div className="absolute inset-x-0 bottom-0 bg-zinc-900/95 p-3 text-center text-sm">
        Server terputus dari aplikasi. Menunggu tersambung lagi… Ketikan tidak dikirim sampai tersambung lagi.
      </div>}
      {phase.name === 'resuming' && <div className="absolute inset-x-0 bottom-0 bg-zinc-900/95 p-3 text-center text-sm">
        Menyambung ulang ke sesi Anda… Ketikan tidak dikirim sampai tersambung lagi.
      </div>}
      {phase.name === 'ended' && <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-3 bg-zinc-900/95 p-3 text-sm">
        <span>{phase.message}</span>
        <Button size="sm" onClick={() => void connect()}><RotateCcw />Buka sesi baru</Button>
      </div>}
    </div>
    {mobile && <div className="flex gap-1 overflow-x-auto border-t border-zinc-800 p-1.5" aria-label="Tombol tambahan">
      {KEYS.map((key) => <button key={key.label} type="button"
        className={cn('min-w-11 shrink-0 rounded-md bg-zinc-800 px-2.5 py-2 font-mono text-sm active:bg-zinc-600', key.modifier && activeModifier === key.modifier && 'bg-zinc-100 text-zinc-900')}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          if (key.modifier) { modifier.current = modifier.current === key.modifier ? null : key.modifier; setActiveModifier(modifier.current) }
          else send(key.data!)
          term.current?.focus()
        }}>{key.label}</button>)}
    </div>}
    <ConfirmDialog open={asking} onOpenChange={(open) => { if (!open && !leaving.current) blocker.reset?.() }}
      title="Akhiri sesi terminal?" description="Shell di server dihentikan. Perintah yang sedang berjalan ikut berhenti, kecuali yang berjalan di tmux atau screen."
      confirmLabel="Akhiri sesi" destructive onConfirm={() => { leaving.current = true; blocker.proceed?.() }} />
    {phase.name === 'choosing' && <Dialog open onOpenChange={(open) => { if (!open) setPhase({ name: 'ended', message: 'Terminal belum dibuka.' }) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lanjutkan sesi yang berjalan?</DialogTitle>
          <DialogDescription>Anda masih punya {phase.sessions.length} sesi terminal yang berjalan di server ini.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] divide-y overflow-y-auto">
          {phase.sessions.map((item) => <li key={item.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">Mulai {formatDateTime(item.startedAt)} <span className="font-mono text-xs text-muted-foreground">· {item.linux_user}</span></p>
              <p className="text-muted-foreground">Ketikan terakhir {formatDateTime(item.lastInput)}</p>
              {item.connected && <p className="text-muted-foreground">Masih terbuka di tab lain, akan dipindahkan ke sini.</p>}
            </div>
            <Button size="sm" aria-label={`Lanjutkan sesi yang mulai ${formatDateTime(item.startedAt)}`} onClick={() => resume(item.id, item.linux_user)}>Lanjutkan</Button>
          </li>)}
        </ul>
        <DialogFooter><Button variant="outline" onClick={() => void openNew()}>Buka sesi baru</Button></DialogFooter>
      </DialogContent>
    </Dialog>}
    {phase.name === 'reauth' && <FormDialog title="Konfirmasi kata sandi" submit="Buka terminal" busyLabel="Memeriksa…"
      description="Ketik kata sandi Anda lagi untuk membuka terminal; konfirmasi berlaku 10 menit."
      onClose={() => setPhase({ name: 'ended', message: 'Terminal belum dibuka.' })}
      onSubmit={async (form) => { await request('/api/servers/reauth', 'POST', { password: form.get('password') }); void connect() }}>
      <div className="grid gap-2">
        <Label htmlFor="reauth-password">Kata sandi</Label>
        <PasswordInput id="reauth-password" name="password" autoComplete="current-password" required autoFocus />
      </div>
    </FormDialog>}
  </div>
}
