/** @jsxImportSource react */
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, ExternalLink, Inbox, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { isStaff, rupiah, type PaymentRequest, type RequestRow } from '../contract'
import { Field } from './fields'
import { Money } from './labels'
import { ListDrawer } from './ListDrawer'
import { useMe } from './me'
import { RequestBadge } from './Portal'
import { ClickableRows, ROW_LINK } from './rows'

const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const FACETS = [{ id: 'status', title: 'Status', options: [{ value: 'menunggu', label: 'Menunggu' }, { value: 'disetujui', label: 'Disetujui' }, { value: 'ditolak', label: 'Ditolak' }, { value: 'dibatalkan', label: 'Dibatalkan' }] }]

const columnsFor = (open: (id: number) => void): Column<RequestRow>[] => [
  { id: 'created', header: 'Dikirim', sortable: true, cell: row => <><button type="button" data-row-link className={ROW_LINK} onClick={() => open(row.id)}>{row.studentName}</button><div className="text-xs text-muted-foreground">{stamp.format(new Date(row.createdAt))}<span className="sm:hidden"> · {row.className ?? '–'}</span></div></> },
  { id: 'class', header: 'Kelas', className: 'hidden sm:table-cell', cell: row => row.className ?? '–' },
  { id: 'guardian', header: 'Wali', className: 'hidden md:table-cell', cell: row => row.guardian ?? '–' },
  { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: row => <Money value={row.total} /> },
  { id: 'status', header: 'Status', className: 'hidden sm:table-cell', cell: row => <RequestBadge status={row.status} /> },
]

/** Staff queue of guardians' transfers (SPEC 9): waiting ones first by default; a row opens in a drawer (`?view=`). */
export default function Verification() {
  const { me, loading } = useMe()
  const table = useDataTable<RequestRow>({ endpoint: '/api/schoolpay/requests', facets: ['status'], defaultSort: '-waiting' })
  const view = useViewParam()
  const rows = table.data?.items ?? []
  // After approving, go on with the next transfer still waiting, if any is on screen.
  const nextWaiting = () => { const next = rows.find(row => row.status === 'menunggu' && String(row.id) !== view.id); if (next) view.open(next.id); else view.close() }
  const detail = useRequestView(view.id, { drawer: true, onApproved: nextWaiting })
  const columns = useMemo(() => columnsFor(view.open), [view.open])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (!isStaff(me?.role)) return <EmptyState icon={Inbox} title="Hanya untuk petugas" />
  return (
    <div className="space-y-6">
      <PageHeader title="Verifikasi transfer" description="Transfer yang dikirim wali lewat portal. Cocokkan bukti dengan mutasi rekening, lalu setujui atau tolak." />
      <ClickableRows><DataTable table={table} columns={columns} facets={FACETS} rowKey={row => row.id} searchPlaceholder="Cari siswa, NIS, atau wali…" empty="Belum ada transfer dari wali." /></ClickableRows>
      <ListDrawer view={view} rows={rows} loading={detail.query.isLoading} error={detail.query.error?.message}
        title={detail.request && `Transfer ${detail.request.studentName}`} status={detail.request && <RequestBadge status={detail.request.status} />}
        subtitle={detail.sent} actions={detail.actions}>{detail.body}</ListDrawer>
    </div>
  )
}

/** A card on the page; plain in the drawer, which is a panel already. */
const Box = ({ drawer, children }: { drawer: boolean; children: ReactNode }) => drawer ? <section className="space-y-3">{children}</section> : <Card className="py-0"><CardContent className="space-y-3 p-4 sm:p-6">{children}</CardContent></Card>

/**
 * One request, for its page and the drawer on Verifikasi transfer: lines, proof, and (staff) approve or reject; (guardian)
 * its state. `drawer` stacks the proof under the lines. `id` null loads nothing.
 */
export function useRequestView(id: string | null, { drawer = false, onApproved }: { drawer?: boolean; onApproved?: () => void } = {}) {
  const { me } = useMe()
  const query = useQuery<PaymentRequest>({ queryKey: [`/api/schoolpay/requests/${id}`], enabled: id !== null })
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null)
  const r = query.data
  if (!r || !me) return { query, request: undefined, actions: null, body: null, sent: null }
  const staff = isStaff(me.role)
  const proof = `/api/schoolpay/requests/${r.id}/proof`
  const actions = staff && r.status === 'menunggu' ? <>
    <Button onClick={() => setDialog('approve')}><Check />Setujui</Button>
    <Button variant="outline" onClick={() => setDialog('reject')}><X />Tolak</Button>
  </> : null
  const sent = <>Dikirim {stamp.format(new Date(r.createdAt))}{r.guardian ? ` oleh ${r.guardian}` : ''}</>
  const body = <>
      <div className={drawer ? 'space-y-4' : 'grid gap-6 lg:grid-cols-2'}>
        <Box drawer={drawer}>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Siswa</dt><dd>{staff ? <Link className="underline-offset-4 hover:underline" to={`/app/siswa/${r.studentId}`}>{r.studentName}</Link> : r.studentName} ({r.nis}){r.className ? ` · ${r.className}` : ''}</dd>
            <dt className="text-muted-foreground">Rekening</dt><dd>{r.methodName}</dd>
            <dt className="text-muted-foreground">Total</dt><dd className="text-lg font-semibold"><Money value={r.total} /></dd>
            {r.note && <><dt className="text-muted-foreground">Catatan</dt><dd>{r.note}</dd></>}
            {r.decidedBy && <><dt className="text-muted-foreground">Diproses</dt><dd>{r.decidedBy} · {stamp.format(new Date(r.decidedAt!))}</dd></>}
            {r.rejectReason && <><dt className="text-muted-foreground">Alasan</dt><dd>{r.rejectReason}</dd></>}
            {r.transaction && <><dt className="text-muted-foreground">Kuitansi</dt><dd>{staff ? <Link className="underline" to={`/app/kuitansi/${r.transaction.id}`}>{r.transaction.number}</Link> : <a className="underline" href={`/k/${r.transaction.token}`} target="_blank" rel="noopener">{r.transaction.number}</a>}{r.transaction.voided ? ' (dibatalkan)' : ''}</dd></>}
          </dl>
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 font-normal">Tagihan</th><th className="py-1 text-right font-normal">Jumlah</th>{r.status === 'menunggu' && <th className="py-1 text-right font-normal">Sisa kini</th>}</tr></thead>
            <tbody>{r.lines.map(line => (
              <tr key={line.lineId} className="border-b last:border-0">
                <td className="py-1">{line.typeName} {line.label}<span className="text-xs text-muted-foreground"> · {line.yearName}</span></td>
                <td className="whitespace-nowrap py-1 text-right tabular-nums">{rupiah(line.amount)}</td>
                {r.status === 'menunggu' && <td className={`whitespace-nowrap py-1 text-right tabular-nums ${line.remaining < line.amount ? 'text-destructive' : 'text-muted-foreground'}`}>{rupiah(line.remaining)}</td>}
              </tr>
            ))}</tbody>
          </table>
        </Box>
        <Box drawer={drawer}>
          <div className="flex items-center justify-between"><h2 className="font-semibold">Bukti transfer</h2><a className="flex items-center gap-1 text-sm underline" href={proof} target="_blank" rel="noopener">Buka<ExternalLink className="size-3" /></a></div>
          {r.proofType === 'application/pdf' ? <p className="text-sm text-muted-foreground">Bukti berupa PDF. Buka di tab baru untuk melihatnya.</p>
            : <img src={proof} alt={`Bukti transfer ${r.studentName}`} className={`${drawer ? 'max-h-[24rem]' : 'max-h-[32rem]'} w-full rounded-md border object-contain`} />}
        </Box>
      </div>
      {dialog === 'approve' && <ConfirmDialog open onOpenChange={(open) => { if (!open) setDialog(null) }} title={`Setujui ${rupiah(r.total)}?`} confirmLabel="Setujui"
        description="Transaksi tercatat hari ini atas nama Anda dengan metode transfer ini, dan kuitansinya bisa dilihat wali."
        onConfirm={async () => { const done = await request<PaymentRequest>(`/api/schoolpay/requests/${r.id}/approve`, 'POST', {}); toast.success(`Disetujui: ${done.transaction?.number}`); setDialog(null); onApproved?.() }} />}
      {dialog === 'reject' && (
        <FormDialog title="Tolak transfer" description="Alasannya terlihat oleh wali." submit="Tolak" busyLabel="Menolak…" destructive onClose={() => setDialog(null)}
          onSubmit={async (data) => { await request(`/api/schoolpay/requests/${r.id}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Transfer ditolak.'); setDialog(null) }}>
          <Field label="Alasan" htmlFor="reject-reason"><Input id="reject-reason" name="reason" required maxLength={300} placeholder="Dana belum masuk, nominal tidak sesuai…" autoComplete="off" /></Field>
        </FormDialog>
      )}
  </>
  return { query, request: r, actions, body, sent }
}

export function RequestPage() {
  const { id } = useParams()
  const { me } = useMe()
  const navigate = useNavigate()
  const view = useRequestView(id ?? null, { onApproved: () => navigate('/app/verifikasi') })
  if (view.query.isLoading || !me) return <Skeleton className="h-60 w-full" />
  const r = view.request
  if (!r) return <EmptyState title="Permintaan tidak ditemukan" description={view.query.error?.message} />
  return (
    <div className="space-y-6">
      <PageHeader title={`Transfer ${r.studentName}`} back={isStaff(me.role) ? { to: '/app/verifikasi', label: 'Verifikasi transfer' } : { to: '/app/transfer', label: 'Transfer saya' }}
        description={<>{view.sent} · <RequestBadge status={r.status} /></>} actions={view.actions ?? undefined} />
      {view.body}
    </div>
  )
}
