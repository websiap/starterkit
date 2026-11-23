/** @jsxImportSource react */
// The administrator's review of identity verifications. A document opens only on request (each opening is logged);
// every decision but approval needs a reason, which the member sees.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { toast } from 'sonner'
import type { VerificationAction, VerificationDetail, VerificationRow } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { DetailDrawer, useViewParam } from '@/ui/DetailDrawer'
import { request } from '@/ui/shared'
import { showNumber } from '@/features/donations/contract'
import { STATUS } from '@/features/donations/app/Verifikasi'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: (['review', 'verified', 'rejected', 'banned', 'draft'] as const).map(value => ({ value, label: STATUS[value].label })) }]
const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const ACTIONS: Record<VerificationAction, { label: string; title: string; destructive: boolean }> = {
  approve: { label: 'Setujui', title: 'Setujui verifikasi', destructive: false },
  reject: { label: 'Tolak…', title: 'Tolak pengajuan', destructive: true },
  ban: { label: 'Blokir…', title: 'Blokir verifikasi', destructive: true },
  revoke: { label: 'Cabut verifikasi…', title: 'Cabut verifikasi', destructive: true },
  unban: { label: 'Buka blokir…', title: 'Buka blokir', destructive: false },
}
const AVAILABLE: Record<VerificationDetail['status'], VerificationAction[]> = {
  review: ['reject', 'ban', 'approve'], verified: ['ban', 'revoke'], rejected: ['ban'], draft: ['ban'], banned: ['unban'],
}

function Decision({ verification, action, onClose }: { verification: VerificationDetail; action: VerificationAction; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    setBusy(true); setError('')
    try {
      await request(`/api/admin/verifikasi/${verification.id}`, 'POST', { action, reason })
      toast.success(`${verification.name}: ${ACTIONS[action].title.toLowerCase()} selesai.`)
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{ACTIONS[action].title}</DialogTitle>
        <DialogDescription>{action === 'approve' ? `${verification.name} akan bisa mencairkan komisi.` : 'Alasan ditampilkan kepada member.'}</DialogDescription></DialogHeader>
      {action !== 'approve' && <div className="space-y-2"><Label htmlFor="reason">Alasan</Label><Textarea id="reason" value={reason} onChange={event => setReason(event.target.value)} maxLength={500} rows={3} autoFocus /></div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
        <Button variant={ACTIONS[action].destructive ? 'destructive' : 'default'} onClick={() => void confirm()} disabled={busy || (action !== 'approve' && !reason.trim())}>{busy ? 'Menyimpan…' : ACTIONS[action].label.replace('…', '')}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

function Review({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, refetch } = useQuery<{ verification: VerificationDetail }>({ queryKey: [`/api/admin/verifikasi/${id}`] })
  const [action, setAction] = useState<VerificationAction | null>(null)
  const [document, setDocument] = useState<{ slot: string; label: string } | null>(null)
  const v = data?.verification
  return <>
    <DetailDrawer open onOpenChange={open => { if (!open) onClose() }} loading={!v && !error} error={error?.message} onRetry={() => void refetch()}
      title={v?.name ?? 'Verifikasi'} subtitle={v?.whatsapp ? showNumber(v.whatsapp) : undefined}
      status={v && <Badge variant={STATUS[v.status].variant}>{STATUS[v.status].label}</Badge>}
      actions={v && <div className="flex flex-wrap gap-2">{AVAILABLE[v.status].map(name => <Button key={name} size="sm" variant={name === 'approve' ? 'default' : 'outline'} onClick={() => setAction(name)}>{ACTIONS[name].label}</Button>)}</div>}>
      {v && <div className="space-y-6 p-4">
        <section className="space-y-2"><h3 className="text-sm font-medium">Data yang diajukan</h3>
          <dl className="divide-y rounded-lg border text-sm">
            {[['Nama di KTP', v.details.idName || '—'], ['Nama akun', v.name], ['Alamat profil', v.party.address || '—'], ['Rekening', v.party.bank ?? '—'], ['Nomor WhatsApp', v.party.whatsappVerified ? 'Terverifikasi' : 'Belum terverifikasi']].map(([key, value]) =>
              <div key={key} className="flex justify-between gap-4 px-3 py-2"><dt className="text-muted-foreground">{key}</dt><dd className="text-right font-medium">{value}</dd></div>)}
          </dl></section>
        <section className="space-y-2"><h3 className="text-sm font-medium">Dokumen</h3>
          <div className="grid gap-2 sm:grid-cols-2">{v.slots.map(slot => <Button key={slot.slot} variant="outline" className="justify-start" disabled={!slot.present} onClick={() => setDocument(slot)}><Eye />{slot.label}{!slot.present && ' (belum ada)'}</Button>)}</div>
          <p className="text-xs text-muted-foreground">Setiap pembukaan dokumen tercatat di riwayat.</p></section>
        {v.status === 'review' && <section className="space-y-2"><h3 className="text-sm font-medium">Periksa sebelum menyetujui</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground"><li>Nama di KTP sama dengan nama akun dan pemilik rekening.</li><li>Wajah di swafoto sama dengan foto KTP, dan KTP terbaca.</li><li>Nomor WhatsApp sudah terverifikasi.</li></ul></section>}
        {v.reason && <p className="rounded-lg border p-3 text-sm"><span className="text-muted-foreground">Alasan terakhir: </span>{v.reason}</p>}
        <section className="space-y-2"><h3 className="text-sm font-medium">Riwayat</h3>
          <ol className="space-y-2 text-sm">{v.log.map((entry, i) => <li key={i}><span className="text-muted-foreground">{when.format(entry.at)} · </span>{entry.action} oleh {entry.actor}{entry.note && <>: “{entry.note}”</>}</li>)}</ol></section>
      </div>}
    </DetailDrawer>
    {v && action && <Decision verification={v} action={action} onClose={() => setAction(null)} />}
    {v && document && <Dialog open onOpenChange={open => { if (!open) { setDocument(null); void refetch() } }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{document.label}</DialogTitle><DialogDescription>Dokumen privat. Tutup setelah selesai memeriksa.</DialogDescription></DialogHeader>
        <img src={`/api/admin/verifikasi/${v.id}/dokumen/${document.slot}`} alt={`${document.label} milik ${v.name}`} className="max-h-[70dvh] w-full rounded-md bg-muted object-contain" referrerPolicy="no-referrer" />
      </DialogContent>
    </Dialog>}
  </>
}

export default function Verifikasi() {
  const table = useDataTable<VerificationRow>({ endpoint: '/api/admin/verifikasi', facets: ['status'], defaultSort: 'submitted_at' })
  const view = useViewParam()
  const columns: Column<VerificationRow>[] = [
    { id: 'name', header: 'Member', sortable: true, cell: row => <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => view.open(row.id)}>{row.name}</button> },
    { id: 'whatsapp', header: 'WhatsApp', cell: row => <span className="tabular-nums">{row.whatsapp ? showNumber(row.whatsapp) : '—'}</span> },
    { id: 'documents', header: 'Dokumen', cell: row => <span className="text-muted-foreground">{row.documents} berkas</span> },
    { id: 'submitted_at', header: 'Diajukan', sortable: true, cell: row => <span className="text-muted-foreground">{row.submittedAt ? when.format(row.submittedAt) : '—'}</span> },
    { id: 'status', header: 'Status', cell: row => <Badge variant={STATUS[row.status].variant}>{STATUS[row.status].label}</Badge> },
  ]
  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Verifikasi identitas</h1>
      <p className="text-sm text-muted-foreground">Identitas member. Verifikasi dibutuhkan sebelum komisi penggalangan bisa dicairkan.</p></div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={row => row.id} searchPlaceholder="Cari nama atau nomor…" empty="Belum ada pengajuan." />
    {view.id && <Review id={view.id} onClose={view.close} />}
  </div>
}
