/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Pause, Play, Trash2 } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { DELETED_SERVERS, type SessionHistoryEntry } from '@/features/servers/contract'
import { Button } from '@/ui/components/button'
import type { Workspace } from '@/ui/shared'
import { DeleteSessionDialog } from './SessionHistory'

/** One asciicast event; `at` is its time with long pauses shortened to IDLE_LIMIT. */
type Event = { at: number; type: string; data: string }
type Cast = { width: number; height: number; events: Event[]; duration: number }

/** Pauses longer than this play as this long, as asciinema's idle time limit does. */
const IDLE_LIMIT = 2
const SPEEDS = [1, 2, 4, 8]

function parseCast(text: string): Cast {
  const [first, ...rest] = text.split('\n').filter(Boolean)
  if (!first) throw new Error('File rekaman kosong atau tidak bisa dibaca.')
  const header = JSON.parse(first) as { width: number; height: number }
  let previous = 0, at = 0
  const events = rest.map((line) => {
    const [time, type, data] = JSON.parse(line) as [number, string, string]
    at += Math.min(Math.max(time - previous, 0), IDLE_LIMIT)
    previous = time
    return { at, type, data }
  })
  return { width: header.width, height: header.height, events, duration: at }
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** Plays a session's recording (output only) in a terminal, with pause, speed, and seeking. */
export default function PlayerPage() {
  const { id, sid } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const holder = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const cast = useRef<Cast | null>(null)
  const index = useRef(0)
  const position = useRef(0)
  const [error, setError] = useState('')
  const [missingSession, setMissingSession] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [shown, setShown] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const cachedSession = id && sid
    ? queryClient.getQueryData<SessionHistoryEntry[]>([`/api/servers/${id}/sessions`])?.find((item) => String(item.id) === sid)
    : undefined
  const backTo = id === DELETED_SERVERS ? '/app/servers/deleted' : `/app/servers/${id}?tab=riwayat`

  useEffect(() => {
    const terminal = new Terminal({ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 14, theme: { background: '#0b0b0c' }, disableStdin: true, cursorBlink: false })
    terminal.open(holder.current!)
    term.current = terminal
    let cancelled = false
    fetch(`/api/servers/${id}/sessions/${sid}/recording`).then(async (response) => {
      if (!response.ok) {
        const message = ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Rekaman tidak bisa dimuat.'
        if (response.status === 404 && message === 'Sesi tidak ditemukan.') setMissingSession(true)
        throw new Error(message)
      }
      const parsed = parseCast(await response.text())
      if (cancelled) return
      cast.current = parsed
      terminal.resize(parsed.width, parsed.height)
      setLoaded(true)
      setPlaying(true)
    }).catch((failure: Error) => { if (!cancelled) setError(failure.message) })
    return () => { cancelled = true; terminal.dispose() }
  }, [id, sid])

  /** Writes the events up to `time`; going back replays from the start. */
  function seek(time: number) {
    const terminal = term.current, recording = cast.current
    if (!terminal || !recording) return
    if (time < position.current) { terminal.reset(); terminal.resize(recording.width, recording.height); index.current = 0 }
    let output = ''
    while (index.current < recording.events.length && recording.events[index.current].at <= time) {
      const event = recording.events[index.current++]
      if (event.type === 'o') output += event.data
      else if (event.type === 'r') {
        terminal.write(output); output = ''
        const [cols, rows] = event.data.split('x').map(Number)
        if (cols && rows) terminal.resize(cols, rows)
      }
    }
    if (output) terminal.write(output)
    position.current = time
    setShown(time)
  }

  useEffect(() => {
    if (!playing || !cast.current) return
    let frame = 0, last = performance.now()
    const step = (now: number) => {
      const next = Math.min(position.current + (now - last) / 1000 * speed, cast.current!.duration)
      last = now
      seek(next)
      if (next >= cast.current!.duration) { setPlaying(false); return }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed])

  const duration = cast.current?.duration ?? 0
  return <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0b0c] text-zinc-100">
    <div className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1.5">
      <Button variant="ghost" size="sm" className="shrink-0 text-zinc-100 hover:bg-zinc-800 hover:text-white" asChild>
        <Link to={backTo}><ArrowLeft />Kembali</Link>
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">Rekaman sesi #{sid} <span className="hidden text-zinc-400 sm:inline">· hanya output; ketikan tidak direkam</span></span>
      {admin && id && sid && !missingSession && (
        <Button variant="ghost" size="sm" className="shrink-0 text-zinc-300 hover:bg-zinc-800 hover:text-red-300" onClick={() => setConfirmDelete(true)}>
          <Trash2 /><span className="hidden sm:inline">Hapus</span>
        </Button>
      )}
    </div>
    <div className="relative min-h-0 flex-1 overflow-auto p-1">
      <div ref={holder} />
      {error && <p role="alert" className="absolute inset-x-4 top-1/3 text-center text-sm">{error}</p>}
      {!loaded && !error && <p role="status" className="absolute inset-x-4 top-1/3 text-center text-sm text-zinc-400">Memuat rekaman…</p>}
    </div>
    {loaded && <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 px-3 py-2">
      <Button size="sm" variant="secondary" aria-label={playing ? 'Jeda' : 'Putar'} onClick={() => {
        if (!playing && position.current >= duration) seek(0)
        setPlaying(!playing)
      }}>{playing ? <Pause /> : <Play />}</Button>
      <input type="range" min={0} max={duration || 0} step={0.1} value={shown} aria-label="Posisi" className="min-w-40 flex-1 accent-emerald-500"
        onChange={(event) => seek(Number(event.target.value))} />
      <span className="font-mono text-xs text-zinc-400">{clock(shown)} / {clock(duration)}</span>
      <div className="flex gap-1">{SPEEDS.map((value) => <button key={value} type="button" onClick={() => setSpeed(value)}
        className={value === speed ? 'rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-900' : 'rounded px-2 py-0.5 text-xs text-zinc-400 hover:text-zinc-100'}>{value}×</button>)}</div>
    </div>}
    {confirmDelete && id && sid && (
      <DeleteSessionDialog
        serverId={id}
        target={{
          id: Number(sid),
          user_name: cachedSession?.user_name,
          started_at: cachedSession?.started_at,
          server_name: cachedSession?.server_name,
        }}
        onClose={() => setConfirmDelete(false)}
        onDeleted={() => navigate(backTo)}
      />
    )}
  </div>
}
