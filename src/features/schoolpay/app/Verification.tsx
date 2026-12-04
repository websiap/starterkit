/** @jsxImportSource react */
import { useState } from 'react'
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
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { isStaff, rupiah, type PaymentRequest, type RequestRow } from '../contract'
import { Field } from './fields'
import { Money } from './labels'
import { useMe } from './me'
import { RequestBadge } from './Portal'

const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const FACETS = [{ id: 'status', title: 'Status', options: [{ value: 'menunggu', label: 'Menunggu' }, { value: 'disetujui', label: 'Disetujui' }, { value: 'ditolak', label: 'Ditolak' }, { value: 'dibatalkan', label: 'Dibatalkan' }] }]

const columns: Column<RequestRow>[] = [
  { id: 'created', header: 'Dikirim', sortable: true, cell: row => <><Link className="font-medium underline-offset-4 hover:underline" to={`/app/transfer/${row.id}`}>{row.studentName}</Link><div className="text-xs text-muted-foreground">{stamp.format(new Date(row.createdAt))}<span className="sm:hidden"> · {row.className ?? '–'}</span></div></> },
  { id: 'class', header: 'Kelas', className: 'hidden sm:table-cell', cell: row => row.className ?? '–' },
  { id: 'guardian', header: 'Wali', className: 'hidden md:table-cell', cell: row => row.guardian ?? '–' },
  { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: row => <Money value={row.total} /> },
  { id: 'status', header: 'Status', className: 'hidden sm:table-cell', cell: row => <RequestBadge status={row.status} /> },
]

/** Staff queue of guardians' transfers (SPEC 9): pending first by default. */
export default function Verification() {
  const { me, loading } = useMe()
  const table = useDataTable<RequestRow>({ endpoint: '/api/schoolpay/requests', facets: ['status'], defaultSort: '-created' })
  if (loading) return <Skeleton className="h-40 w-full" />
  if (!isStaff(me?.role)) return <EmptyState icon={Inbox} title="Hanya untuk petugas" />
  return (
    <div className="space-y-6">
      <PageHeader title="Verifikasi transfer" description="Transfer yang dikirim wali lewat portal. Cocokkan bukti dengan mutasi rekening, lalu setujui atau tolak." />
      <DataTable table={table} columns={columns} facets={FACETS} rowKey={row => row.id} searchPlaceholder="Cari siswa, NIS, atau nomor wali…" empty="Belum ada transfer dari wali." />
    </div>
  )
}

/** One request: lines, proof, and (staff) approve or reject; (guardian) its state. */
export function RequestPage() {
  const { id } = useParams()
  const { me } = useMe()
  const navigate = useNavigate()
  const query = useQuery<PaymentRequest>({ queryKey: [`/api/schoolpay/requests/${id}`] })
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null)
  if (query.isLoading || !me) return <Skeleton className="h-60 w-full" />
  const r = query.data
  if (!r) return <EmptyState title="Permintaan tidak ditemukan" description={query.error?.message} />
  const staff = isStaff(me.role)
  const proof = `/api/schoolpay/requests/${r.id}/proof`
  return (
    <div className="space-y-6">
      <PageHeader title={`Transfer ${r.studentName}`} back={staff ? { to: '/app/verifikasi', label: 'Verifikasi transfer' } : { to: '/app/transfer', label: 'Transfer saya' }}
        description={<>Dikirim {stamp.format(new Date(r.createdAt))}{r.guardian ? ` oleh ${r.guardian}` : ''} · <RequestBadge status={r.status} /></>}
        actions={staff && r.status === 'menunggu' ? <>
          <Button onClick={() => setDialog('approve')}><Check />Setujui</Button>
          <Button variant="outline" onClick={() => setDialog('reject')}><X />Tolak</Button>
        </> : undefined} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardContent className="space-y-3 p-4 sm:p-6">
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
        </CardContent></Card>
        <Card><CardContent className="space-y-2 p-4 sm:p-6">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Bukti transfer</h2><a className="flex items-center gap-1 text-sm underline" href={proof} target="_blank" rel="noopener">Buka<ExternalLink className="size-3" /></a></div>
          {r.proofType === 'application/pdf' ? <p className="text-sm text-muted-foreground">Bukti berupa PDF. Buka di tab baru untuk melihatnya.</p>
            : <img src={proof} alt={`Bukti transfer ${r.studentName}`} className="max-h-[32rem] w-full rounded-md border object-contain" />}
        </CardContent></Card>
      </div>
      {dialog === 'approve' && <ConfirmDialog open onOpenChange={(open) => { if (!open) setDialog(null) }} title={`Setujui ${rupiah(r.total)}?`} confirmLabel="Setujui"
        description="Transaksi tercatat hari ini atas nama Anda dengan metode transfer ini, dan kuitansinya bisa dilihat wali."
        onConfirm={async () => { const done = await request<PaymentRequest>(`/api/schoolpay/requests/${r.id}/approve`, 'POST', {}); toast.success(`Disetujui: ${done.transaction?.number}`); setDialog(null); navigate('/app/verifikasi') }} />}
      {dialog === 'reject' && (
        <FormDialog title="Tolak transfer" description="Alasannya terlihat oleh wali." submit="Tolak" busyLabel="Menolak…" destructive onClose={() => setDialog(null)}
          onSubmit={async (data) => { await request(`/api/schoolpay/requests/${r.id}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Transfer ditolak.'); setDialog(null) }}>
          <Field label="Alasan" htmlFor="reject-reason"><Input id="reject-reason" name="reason" required maxLength={300} placeholder="Dana belum masuk, nominal tidak sesuai…" autoComplete="off" /></Field>
        </FormDialog>
      )}
    </div>
  )
}
