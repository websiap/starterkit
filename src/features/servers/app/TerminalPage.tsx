/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { TERMINAL_CLOSE, type Reauth, type ServerDetail, type TerminalEvent } from '@/features/servers/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { RequestError, request } from '@/ui/shared'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'

type Phase = { name: 'checking' } | { name: 'reauth' } | { name: 'connecting' } | { name: 'open' } | { name: 'ended'; message: string }

const PING_MS = 25_000

/** Why the relay closed the terminal, for the user. */
function endMessage(code: number, exit: TerminalEvent | null): string {
  if (exit) return exit.code === 0 ? 'Sesi selesai.' : `Shell berhenti dengan kode ${exit.code}.`
  switch (code) {
    case TERMINAL_CLOSE.forced: return 'Sesi ditutup oleh admin.'
    case TERMINAL_CLOSE.idle: return 'Sesi ditutup karena tidak ada ketikan terlalu lama.'
    case TERMINAL_CLOSE.max: return 'Sesi ditutup karena mencapai batas lama sesi.'
    case TERMINAL_CLOSE.agentLost: return 'Koneksi ke agent di server terputus.'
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
  const modifier = useRef<'ctrl' | 'alt' | null>(null)
  const [activeModifier, setActiveModifier] = useState<'ctrl' | 'alt' | null>(null)
  const [phase, setPhase] = useState<Phase>({ name: 'checking' })

  const send = useCallback((data: string) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return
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
    return () => { observer.disconnect(); socket.current?.close(1000); terminal.dispose() }
  }, [send])

  const connect = useCallback(async () => {
    const terminal = term.current!
    setPhase({ name: 'connecting' })
    let sessionId: number
    try {
      sessionId = (await request<{ id: number }>(`/api/servers/${id}/sessions`, 'POST')).id
    } catch (error) {
      if (error instanceof RequestError && (error.data as { code?: string } | null)?.code === 'reauth') return setPhase({ name: 'reauth' })
      return setPhase({ name: 'ended', message: error instanceof Error ? error.message : 'Gagal membuka terminal.' })
    }
    fit.current!.fit()
    const url = new URL(`/api/servers/${id}/terminal`, location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.search = new URLSearchParams({ session: String(sessionId), cols: String(terminal.cols), rows: String(terminal.rows) }).toString()
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    socket.current = ws
    let exit: TerminalEvent | null = null
    let opened = false
    const ping = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping') }, PING_MS)
    ws.onopen = () => { opened = true; terminal.reset(); terminal.focus(); setPhase({ name: 'open' }) }
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return terminal.write(new Uint8Array(event.data as ArrayBuffer))
      if (event.data === 'pong') return
      try { exit = JSON.parse(event.data) as TerminalEvent } catch { /* unknown control message */ }
    }
    ws.onclose = (event) => {
      clearInterval(ping)
      if (socket.current === ws) socket.current = null
      setPhase({ name: 'ended', message: opened ? endMessage(event.code, exit) : 'Tidak bisa membuka terminal. Pastikan server online, lalu coba lagi.' })
    }
  }, [id])

  // Ask for the password first when this login session has not confirmed it recently.
  useEffect(() => {
    let cancelled = false
    request<Reauth>('/api/servers/reauth').then((reauth) => {
      if (cancelled) return
      if (reauth.until) void connect()
      else setPhase({ name: 'reauth' })
    }).catch((error) => { if (!cancelled) setPhase({ name: 'ended', message: error instanceof Error ? error.message : 'Gagal memuat.' }) })
    return () => { cancelled = true }
  }, [connect])

  const status = phase.name === 'open' ? 'Tersambung' : phase.name === 'connecting' ? 'Menyambung…' : phase.name === 'ended' ? 'Terputus' : ''

  return <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0b0c] text-zinc-100">
    <div className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1.5">
      <Button variant="ghost" size="sm" className="text-zinc-100 hover:bg-zinc-800 hover:text-white" asChild>
        <Link to={`/app/servers/${id}`}><ArrowLeft />Kembali</Link>
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{data?.server.name ?? 'Terminal'} <span className="text-zinc-400">· root</span></span>
      <span className={cn('text-xs', phase.name === 'open' ? 'text-emerald-400' : 'text-zinc-400')} role="status">{status}</span>
    </div>
    <div className="relative min-h-0 flex-1 p-1">
      <div ref={holder} className="h-full w-full" />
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
    {phase.name === 'reauth' && <FormDialog title="Konfirmasi kata sandi" submit="Buka terminal" busyLabel="Memeriksa…"
      description="Terminal memberi akses root ke server. Ketik kata sandi Anda lagi; konfirmasi berlaku 10 menit."
      onClose={() => setPhase({ name: 'ended', message: 'Terminal belum dibuka.' })}
      onSubmit={async (form) => { await request('/api/servers/reauth', 'POST', { password: form.get('password') }); void connect() }}>
      <div className="grid gap-2">
        <Label htmlFor="reauth-password">Kata sandi</Label>
        <PasswordInput id="reauth-password" name="password" autoComplete="current-password" required autoFocus />
      </div>
    </FormDialog>}
  </div>
}
