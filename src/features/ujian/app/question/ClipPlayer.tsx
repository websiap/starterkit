/** @jsxImportSource react */
import { useEffect } from 'react'
import { Pause, Play, RotateCw, Volume2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { useClip } from './clips'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** A question's clip. With a limit it plays from the start to the end: no pause, no seeking, and each start counts. */
export function ClipPlayer({ id, limit, played, onPlay }: { id: string; limit: number; played: number; onPlay: () => void }) {
  const [clips, { status, playing, time, duration }, busy] = useClip(id), left = limit - played
  useEffect(() => { void clips?.load(id) }, [clips, id])
  const start = async () => { if (await clips?.play(id, limit > 0)) onPlay() }
  return <div className="mb-4 rounded-xl border bg-card p-3" role="group" aria-label="Audio soal">
    <div className="flex items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground"><Volume2 className="size-5" /></span>
      <div className="min-w-0 flex-1 space-y-1.5">
        {limit === 0 && status === 'ready' && duration > 0
          ? <input type="range" className="h-6 w-full accent-primary" min={0} max={duration} step={0.1} value={Math.min(time, duration)} onChange={event => clips?.seek(id, Number(event.target.value))} aria-label="Posisi audio" />
          : <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${duration ? Math.min(100, time / duration * 100) : 0}%` }} /></div>}
        <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">{status === 'loading' ? 'Mengunduh audio…' : status === 'failed' ? 'Audio belum terunduh. Periksa koneksi.'
          : playing ? `${clock(time)}${duration ? ` / ${clock(duration)}` : ''}` : limit > 0 && left <= 0 ? 'Audio ini sudah tidak bisa diputar lagi.' : limit > 0 ? `Sisa putar: ${left}` : duration ? clock(duration) : 'Siap diputar'}</p>
      </div>
      {status === 'failed' ? <Button type="button" variant="outline" className="h-11" onClick={() => void clips?.load(id)}><RotateCw />Coba lagi</Button>
        : playing && limit === 0 ? <Button type="button" variant="outline" className="h-11" onClick={() => clips?.pause(id)}><Pause />Jeda</Button>
        : <Button type="button" className="h-11" disabled={status !== 'ready' || busy || (limit > 0 && left <= 0)} onClick={() => void start()}><Play />{playing ? 'Diputar' : 'Putar'}</Button>}
    </div>
    {limit > 0 && left > 0 && !playing && <p className="mt-2 text-xs text-muted-foreground">Setelah ditekan, audio diputar sampai habis dan tidak bisa dijeda.</p>}
  </div>
}
