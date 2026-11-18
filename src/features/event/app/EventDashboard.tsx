/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import type { PendingTransfer } from '../payments'
import { formatDay, formatTime, rupiah } from '../format'
import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { EventWorkspace, attempt, useEvent } from './EventWorkspace'
import { fromNow, useCanManage } from './format'
import { PublishDialog } from './PublishDialog'
import { setupSteps } from './setup'

/** `/app/acara/:id`: the setup checklist and the event's timing. KPIs and recent activity come in phase 6. */
export default function EventDashboardPage() {
  return <EventWorkspace><EventDashboard /></EventWorkspace>
}

function EventDashboard() {
  const event = useEvent()
  return <div className="space-y-6">
    <Timing />
    {!event.setup_dismissed && <SetupChecklist />}
    {event.settings.transfer && <PendingTransfers />}
    <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
      Ringkasan penjualan, peserta, dan aktivitas terbaru akan tampil di sini setelah tiket mulai terjual.
    </div>
  </div>
}

/** "Mulai 3 hari lagi", "Sedang berlangsung", "Sudah selesai". */
function Timing() {
  const event = useEvent()
  const start = event.next_starts_at
  const end = event.last_ends_at
  if (!start || !end) return null
  const now = Date.now()
  const text = Date.parse(end) < now ? `Selesai ${fromNow(end)}`
    : Date.parse(start) <= now ? 'Sedang berlangsung'
      : `${event.kind === 'recurring' ? 'Jadwal berikutnya' : 'Mulai'} ${fromNow(start)}`
  return <p className="text-sm font-medium">{text}</p>
}

function SetupChecklist() {
  const event = useEvent()
  const canManage = useCanManage()
  const [publishing, setPublishing] = useState(false)
  const steps = setupSteps(event)
  const done = steps.filter((step) => step.complete).length
  const complete = done === steps.length

  return <section className="rounded-xl border bg-card p-5" aria-labelledby="setup-title">
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 id="setup-title" className="font-semibold">{complete ? 'Acaramu siap' : 'Siapkan acaramu'}</h2>
        <p className="text-sm text-muted-foreground">{done} dari {steps.length} langkah selesai. Beberapa langkah singkat dan tiket siap dijual.</p>
      </div>
      {complete && canManage && <Button variant="ghost" size="icon" aria-label="Tutup daftar persiapan"
        onClick={() => void attempt(() => request(`/api/admin/acara/${event.id}`, 'PATCH', { setup_dismissed: true }), 'Daftar persiapan ditutup.')}><X /></Button>}
    </div>
    <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-success transition-all" style={{ width: `${(done / steps.length) * 100}%` }} /></div>
    <ol className="divide-y">
      {steps.map((step) => <li key={step.id} className="flex items-center justify-between gap-4 py-3">
        <div className="flex items-start gap-3">
          {step.complete ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-label="Selesai" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label="Belum" />}
          <div><p className={cn('text-sm font-medium', step.complete && 'text-muted-foreground')}>{step.title}</p><p className="text-sm text-muted-foreground">{step.complete ? step.done : step.todo}</p></div>
        </div>
        {!step.complete && canManage && (step.id === 'publish'
          ? <Button size="sm" onClick={() => setPublishing(true)}>{step.action}</Button>
          : <Button size="sm" variant="outline" asChild><Link to={`/app/acara/${event.id}/${step.path}`}>{step.action}</Link></Button>)}
      </li>)}
    </ol>
    <PublishDialog event={event} open={publishing} onOpenChange={setPublishing} />
  </section>
}

/** Transfer orders waiting for the organizer: the money arrived? Mark paid. */
function PendingTransfers() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data } = useQuery<PendingTransfer[]>({ queryKey: [`/api/acara/${event.id}/transfer`] })
  const [marking, setMarking] = useState<PendingTransfer | null>(null)
  if (!data || data.length === 0) return null
  return <section className="rounded-xl border bg-card" aria-labelledby="transfers-title">
    <header className="border-b px-5 py-3"><h2 id="transfers-title" className="font-semibold">Menunggu konfirmasi transfer</h2>
      <p className="text-sm text-muted-foreground">Cocokkan nominal dan kode pesanan di mutasi rekening, lalu tandai lunas.</p></header>
    <ul className="divide-y">{data.map((order) => <li key={order.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium"><span className="font-mono">{order.code}</span> · {order.name}</p>
        <p className="text-sm text-muted-foreground">{rupiah(order.total)} · +{order.phone}{order.status === 'expired' ? ' · kedaluwarsa' : order.reserved_until ? ` · ditahan sampai ${formatDay(order.reserved_until, event.timezone)} ${formatTime(order.reserved_until, event.timezone)}` : ''}</p>
      </div>
      {order.payment_reported_at && <Badge variant="warning">Pembeli sudah transfer</Badge>}
      {canManage && <Button size="sm" variant="outline" onClick={() => setMarking(order)}>Tandai lunas</Button>}
    </li>)}</ul>
    <ConfirmDialog open={marking !== null} onOpenChange={(o) => { if (!o) setMarking(null) }} confirmLabel="Tandai lunas"
      title={`Tandai ${marking?.code ?? ''} lunas?`} description={marking ? `Pastikan ${rupiah(marking.total)} dengan berita ${marking.code} sudah masuk ke rekening. Tiket pembeli menjadi lunas.` : ''}
      onConfirm={async () => { if (marking) { await request(`/api/admin/acara/${event.id}/pesanan/${marking.id}/lunas`, 'POST'); toast.success('Pesanan ditandai lunas.') } }} />
  </section>
}
