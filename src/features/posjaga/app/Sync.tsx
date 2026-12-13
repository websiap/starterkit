/** @jsxImportSource react */
// The truth about what has and has not reached the server, at the top of every officer page.
import { useState } from 'react'
import { CircleCheck, CloudOff, LogIn, RefreshCw, TriangleAlert } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { cn } from '@/ui/utils'
import { clock } from './format'
import { discardFile, discardOp, discardedWith, retry, retryFile, sync, type Live } from './live'
import { describeOp, type FileEntry, type QueuedOp } from './queue'

export function SyncStatus({ live }: { live: Live }) {
  const { unsent, sending, outcome, refused, others } = live
  const phase = outcome?.phase
  const count = `${unsent} catatan belum terkirim`
  const state = phase === 'auth' ? { icon: LogIn, text: unsent ? `Perlu masuk lagi. ${count}, tersimpan di HP.` : 'Perlu masuk lagi untuk memuat data terbaru.', tone: 'text-warning' }
    : sending && unsent ? { icon: RefreshCw, text: `Mengirim ${unsent} catatan…`, tone: 'text-muted-foreground' }
    : unsent ? { icon: phase === 'offline' ? CloudOff : TriangleAlert, text: `${count}, tersimpan di HP.${phase === 'offline' ? ' Terkirim sendiri saat ada sinyal.' : ''}`, tone: 'text-warning' }
    : phase === 'offline' ? { icon: CloudOff, text: 'Tanpa koneksi. Catatan tetap bisa dibuat.', tone: 'text-muted-foreground' }
    : phase === 'error' ? { icon: TriangleAlert, text: outcome?.message ?? 'Server belum bisa dihubungi.', tone: 'text-warning' }
    : phase === 'ok' ? { icon: CircleCheck, text: `Tersinkron, ${clock(new Date())}`, tone: 'text-muted-foreground' }
    : { icon: RefreshCw, text: 'Memuat data terbaru…', tone: 'text-muted-foreground' }
  return <div className="space-y-2">
    <div role="status" className={cn('flex min-h-9 items-center gap-2 text-sm', state.tone)}>
      <state.icon className={cn('size-4 shrink-0', sending && state.icon === RefreshCw && 'motion-safe:animate-spin')} /><span className="min-w-0 flex-1">{state.text}</span>
      {phase === 'auth' ? <Button asChild size="sm" className="h-9"><a href="/login">Masuk</a></Button>
        : (unsent > refused || phase === 'error') && !sending && <Button size="sm" variant="outline" className="h-9" onClick={() => void sync()}>Kirim sekarang</Button>}
    </div>
    {unsent > 0 && phase === 'error' && outcome?.message && <p className="text-sm text-muted-foreground">{outcome.message}</p>}
    {others > 0 && <p className="rounded-lg border px-3 py-2 text-sm">Di HP ini ada {others} catatan akun lain yang belum terkirim. Pemiliknya perlu masuk lagi di HP ini.</p>}
    {refused > 0 && <Refused live={live} />}
  </div>
}

/** What the server refused. Only the officer discards it, after reading what goes with it. */
function Refused({ live }: { live: Live }) {
  const [asking, setAsking] = useState<QueuedOp | FileEntry | null>(null)
  const ops = live.queue.filter((entry) => entry.status === 'failed')
  const files = live.files.filter((file) => file.error)
  const describe = (entry: QueuedOp) => describeOp(entry.op, live.view?.guests ?? [], live.view?.incidents ?? [], live.queue)
  const fileName = (file: FileEntry) => (file.input.kind === 'photo' ? 'Foto' : 'Rekaman suara')
  const along = asking && 'op' in asking ? discardedWith(asking) : null
  const lost = along ? [...along.ops.slice(1).map(describe), ...along.files.map(fileName)] : []
  return <section aria-labelledby="refused" className="space-y-3 rounded-xl border border-warning/50 bg-warning/5 p-4">
    <div><h2 id="refused" className="font-semibold">Perlu diperiksa</h2><p className="text-sm text-muted-foreground">Server menolak catatan ini. Laporan shift belum bisa dikirim sampai semuanya beres.</p></div>
    <ul className="divide-y">
      {ops.map((entry) => <li key={entry.seq} className="space-y-2 py-3 first:pt-0 last:pb-0"><div><p className="text-sm font-medium">{describe(entry)}</p><p className="text-sm text-muted-foreground">{entry.error}</p></div>
        <div className="flex gap-2"><Button size="sm" variant="outline" className="h-10" disabled={live.sending} onClick={() => void retry(entry)}>Coba kirim lagi</Button><Button size="sm" variant="ghost" className="h-10 text-destructive" disabled={live.sending} onClick={() => setAsking(entry)}>Buang</Button></div></li>)}
      {files.map((file) => <li key={file.id} className="space-y-2 py-3 first:pt-0 last:pb-0"><div><p className="text-sm font-medium">{fileName(file)}</p><p className="text-sm text-muted-foreground">{file.error}</p></div>
        <div className="flex gap-2"><Button size="sm" variant="outline" className="h-10" disabled={live.sending} onClick={() => void retryFile(file)}>Coba kirim lagi</Button><Button size="sm" variant="ghost" className="h-10 text-destructive" disabled={live.sending} onClick={() => setAsking(file)}>Buang</Button></div></li>)}
    </ul>
    <ConfirmDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null) }} title="Buang catatan ini?" destructive confirmLabel="Buang" cancelLabel="Simpan dulu"
      description={asking ? `${'op' in asking ? describe(asking) : fileName(asking)} akan dihapus dari HP ini dan tidak masuk laporan.` : ''}
      onConfirm={() => asking && ('op' in asking ? discardOp(asking) : discardFile(asking))}>
      {lost.length > 0 && <div className="text-sm"><p className="font-medium">Ikut terbuang:</p><ul className="list-disc pl-5 text-muted-foreground">{lost.slice(0, 8).map((item, index) => <li key={index}>{item}</li>)}{lost.length > 8 && <li>dan {lost.length - 8} lainnya</li>}</ul></div>}
    </ConfirmDialog>
  </section>
}
