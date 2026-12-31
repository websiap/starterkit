/** @jsxImportSource react */
// Reseller > Pendaftaran (`/admin/reseller/applications`): customers' applications by status; Setujui into a group or
// Tolak with a reason. The buyer is told by email either way.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminLink } from './RequireAccess'
import { Check, ExternalLink, MessageCircle, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import type { ResellerGroup } from '@/features/shopkit/customer'
import { whatsappLink } from '@/features/shopkit/format'
import { APPLICATION_STATUS_LABELS, SIGNUP_LIMITS, type Application, type ApplicationStatus, type SignupForm } from '@/features/shopkit/reseller-signup'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { Field, Select } from './fields'
import { RESELLER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/reseller-applications'
const STATUSES: ApplicationStatus[] = ['pending', 'approved', 'rejected']
const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function ResellerApplications() {
  const [params, setParams] = useSearchParams()
  const status = (STATUSES.includes(params.get('status') as ApplicationStatus) ? params.get('status') : 'pending') as ApplicationStatus
  const { data } = useQuery<{ items: Application[]; counts: Record<ApplicationStatus, number> }>({ queryKey: [`${API}?status=${status}`] })
  const { data: form } = useQuery<SignupForm>({ queryKey: ['/api/admin/shopkit/reseller-form'] })
  const [deciding, setDeciding] = useState<{ app: Application; action: 'approve' | 'reject' } | null>(null)
  return <div className="space-y-6">
    <PageHeader title="Reseller" description="Pelanggan yang mendaftar lewat halaman Pendaftaran Reseller. Setujui untuk memasukkannya ke grup reseller."
      actions={form?.enabled ? <Button variant="outline" asChild><a href="/daftar-reseller" target="_blank" rel="noopener"><ExternalLink />Buka Halaman</a></Button> : undefined} />
    <SectionNav links={RESELLER_LINKS} label="Menu reseller" />
    {form && !form.enabled && <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm">Halaman pendaftaran sedang ditutup. Buka di tab <Link to="/admin/reseller/form" className="font-medium underline">Formulir</Link>.</p>}
    <div role="tablist" aria-label="Status pendaftaran" className="flex gap-2">{STATUSES.map((s) => <button key={s} role="tab" aria-selected={s === status}
      onClick={() => setParams(s === 'pending' ? {} : { status: s }, { replace: true })}
      className={cn('rounded-full border px-3 py-1 text-sm', s === status ? 'border-primary bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted')}>
      {APPLICATION_STATUS_LABELS[s]}{data ? ` (${data.counts[s]})` : ''}</button>)}</div>
    {data && !data.items.length && <EmptyState icon={UserPlus} title={status === 'pending' ? 'Tidak ada pendaftaran yang menunggu' : `Belum ada pendaftaran ${APPLICATION_STATUS_LABELS[status].toLowerCase()}`}
      description="Pendaftaran baru juga dikirim ke email staf." />}
    <ul className="space-y-3">{data?.items.map((app) => {
      const wa = whatsappLink(app.phone, `Halo ${app.customer?.name ?? ''}, terima kasih sudah mendaftar jadi reseller.`)
      return <li key={app.id} className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {app.customer ? <AdminLink to={`/admin/customer/${app.customer.code}/detail`} className="font-medium hover:underline">{app.customer.name}</AdminLink> : <p className="font-medium text-muted-foreground">Pelanggan dihapus</p>}
            <p className="text-sm text-muted-foreground">{[app.customer?.email, app.phone, app.regionLabel].filter(Boolean).join(' · ')}</p>
            <p className="text-xs text-muted-foreground">Mendaftar {time.format(app.createdAt)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {wa && <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noopener"><MessageCircle />WhatsApp</a></Button>}
            {app.status === 'pending' && app.customer && <>
              <Button size="sm" variant="outline" onClick={() => setDeciding({ app, action: 'reject' })}><X />Tolak</Button>
              <Button size="sm" onClick={() => setDeciding({ app, action: 'approve' })}><Check />Setujui</Button>
            </>}
          </div>
        </div>
        {app.answers.length > 0 && <dl className="grid gap-x-4 gap-y-1 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-[minmax(0,14rem)_1fr]">
          {app.answers.map((a, i) => <div key={i} className="contents"><dt className="text-muted-foreground">{a.label}</dt><dd className="whitespace-pre-line">{a.value}</dd></div>)}
        </dl>}
        {app.status !== 'pending' && <p className="text-sm text-muted-foreground">
          {app.status === 'approved' ? `Disetujui ke grup ${app.groupName ?? '(grup dihapus)'}` : `Ditolak${app.reason ? `: ${app.reason}` : ''}`}
          {app.decidedAt && ` · ${time.format(app.decidedAt)}`}{app.decidedBy && ` oleh ${app.decidedBy}`}</p>}
      </li>
    })}</ul>
    {deciding && <DecideDialog app={deciding.app} action={deciding.action} defaultGroup={form?.defaultGroupId ?? null} onClose={() => setDeciding(null)} />}
  </div>
}

function DecideDialog({ app, action, defaultGroup, onClose }: { app: Application; action: 'approve' | 'reject'; defaultGroup: number | null; onClose: () => void }) {
  const { data: groups = [] } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const [group, setGroup] = useState(defaultGroup === null ? '' : String(defaultGroup))
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = group || (groups.length === 1 ? String(groups[0]!.id) : '')
  async function submit() {
    setBusy(true); setError('')
    try {
      await request(`${API}/${app.id}`, 'POST', action === 'approve' ? { action, groupId: Number(chosen) } : { action, reason })
      toast.success(action === 'approve' ? 'Pendaftaran disetujui.' : 'Pendaftaran ditolak.'); onClose()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      setError(fields ? Object.values(fields)[0]! : failure instanceof Error ? failure.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="min-w-0 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{action === 'approve' ? 'Setujui pendaftaran?' : 'Tolak pendaftaran?'}</DialogTitle>
        <DialogDescription>{app.customer?.name} diberi tahu lewat email{action === 'approve' ? ' dan langsung melihat harga reseller grupnya.' : '. Ia bisa mendaftar lagi.'}</DialogDescription>
      </DialogHeader>
      {action === 'approve'
        ? groups.length === 0
          ? <p className="text-sm">Belum ada grup reseller. <Link to="/admin/reseller/list?new=1" className="font-medium text-primary underline">Buat grup</Link> dulu.</p>
          : <Field id="group" label="Grup reseller"><Select id="group" value={chosen} onChange={setGroup}
            options={[{ value: '', label: 'Pilih grup' }, ...groups.map((g) => ({ value: String(g.id), label: g.name }))]} /></Field>
        : <Field id="reason" label="Alasan (dikirim ke pendaftar)" hint="Opsional."><Textarea id="reason" className="field-sizing-fixed" rows={3} maxLength={SIGNUP_LIMITS.reason} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Batal</Button>
        <Button variant={action === 'reject' ? 'destructive' : 'default'} disabled={busy || (action === 'approve' && !chosen)} onClick={() => void submit()}>
          {action === 'approve' ? 'Setujui' : 'Tolak'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
