/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Copy, ExternalLink, PartyPopper } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { request } from '@/ui/shared'
import type { EventDetail } from '../contract'
import { errorMessage } from './format'
import { publishIssues } from './setup'

/**
 * "Siap tayang?": lists what would stop people from booking, each with a way to fix it, and still allows publishing.
 * After publishing it shows the public link to share.
 */
export function PublishDialog({ event, open, onOpenChange }: { event: EventDetail; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [published, setPublished] = useState(false)
  const issues = publishIssues(event)
  const url = `${location.origin}/acara/${event.slug}`

  async function publish() {
    setBusy(true)
    try { await request(`/api/admin/acara/${event.id}/status`, 'POST', { status: 'live' }); setPublished(true) }
    catch (failure) { toast.error(errorMessage(failure, 'Gagal mempublikasikan acara.')) }
    finally { setBusy(false) }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(url); toast.success('Tautan disalin.') }
    catch { toast.error('Tidak bisa menyalin. Salin manual dari kotak tautan.') }
  }

  const close = (next: boolean) => { if (!busy) { onOpenChange(next); if (!next) setPublished(false) } }

  if (published) return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader className="items-center text-center">
        <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-success/15"><PartyPopper className="size-6 text-success" /></div>
        <DialogTitle>Acaramu sudah tayang!</DialogTitle>
        <DialogDescription>Halaman acara kini bisa dibuka siapa saja. Bagikan tautannya.</DialogDescription>
      </DialogHeader>
      <div className="flex gap-2"><Input readOnly value={url} aria-label="Tautan acara" onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => void copy()}><Copy />Salin</Button></div>
      <DialogFooter className="sm:justify-between">
        <Button variant="outline" asChild><a href={`https://wa.me/?text=${encodeURIComponent(`${event.title}\n${url}`)}`} target="_blank" rel="noreferrer">Bagikan ke WhatsApp</a></Button>
        <div className="flex gap-2">
          <Button variant="outline" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLink />Lihat halaman</a></Button>
          <Button onClick={() => close(false)}>Selesai</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{issues.length ? 'Perbaiki dulu sebelum tayang' : 'Siap tayang?'}</DialogTitle>
        <DialogDescription>{event.cancelled ? 'Halaman acara terbuka untuk umum dan menyebutkan bahwa acara ini dibatalkan. Tiketnya tidak dijual.' : 'Mempublikasikan membuat halaman acara terbuka untuk umum dan membuka pendaftaran.'}</DialogDescription>
      </DialogHeader>
      {issues.length > 0 && <ul className="space-y-2">
        {issues.map((issue) => <li key={issue.id} className="flex items-start justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3">
          <div className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /><div><p className="text-sm font-medium">{issue.title}</p><p className="text-sm text-muted-foreground">{issue.todo}</p></div></div>
          <Button size="sm" variant="outline" asChild onClick={() => onOpenChange(false)}><Link to={`/app/acara/${event.id}/${issue.path}`}>{issue.action}</Link></Button>
        </li>)}
      </ul>}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={() => close(false)}>Batal</Button>
        <Button variant={issues.length ? 'outline' : 'default'} disabled={busy} onClick={() => void publish()}>{issues.length ? 'Publikasikan saja' : 'Publikasikan'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
