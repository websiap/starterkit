/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { FormSheet } from '@/ui/FormSheet'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { PROOF_LABEL, longDate, rupiah, type HouseDues, type ProofRow } from '../contract'
import { ErrorBox, Field, Line, Lines, Load, Money, Section } from './bits'
import { useMe } from './me'
import { HouseLink, SplitList, keyOf, splitLines, type Split } from './pay'
import { photoUrl } from './photo'

const Status = ({ row }: { row: ProofRow }) => <Badge variant={row.status === 'ditolak' ? 'destructive' : 'secondary'}>{PROOF_LABEL[row.status]}</Badge>
const Actions = ({ row }: { row: ProofRow }) => <RowActions label={`Aksi untuk bukti rumah ${row.houseNumber}`} actions={[{ label: 'Lihat foto', to: photoUrl(row.photo), external: true }, { label: 'Buka kuitansi', hidden: !row.receipt, to: `/kuitansi/${row.receipt}`, external: true }]} />

const FACETS = ['status']
const facets: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'disetujui', label: 'Disetujui' }, { value: 'ditolak', label: 'Ditolak' }] }]
const columns: Column<ProofRow>[] = [
  { id: 'at', header: 'Dikirim', sortable: true, cell: row => <span className="whitespace-nowrap">{longDate(row.at)}</span> },
  { id: 'house', header: 'Rumah', cell: row => <><HouseLink id={row.houseId} number={row.houseNumber} /><div className="text-xs text-muted-foreground">{row.headName}</div></> },
  { id: 'total', header: 'Jumlah', sortable: true, cell: row => <Money value={row.total} /> },
  { id: 'status', header: 'Status', className: 'min-w-40 whitespace-normal', cell: row => <><Status row={row} />{row.reason && <div className="text-xs text-muted-foreground">{row.reason}</div>}</> },
  { id: 'by', header: 'Diperiksa oleh', cell: row => row.decidedBy ?? '–' },
]

export default function Proofs() {
  const table = useDataTable<ProofRow>({ endpoint: '/api/bukuwarga/proofs/done', facets: FACETS, defaultSort: '-at' })
  return <div className="space-y-6">
    <PageHeader title="Bukti transfer" description="Dikirim warga dari halaman rumahnya. Cocokkan dengan mutasi rekening sebelum menyetujui." />
    <Load<ListPage<ProofRow>> url="/api/bukuwarga/proofs?sort=at&size=50">{({ items, total }) => <Section title={total ? `Menunggu diperiksa (${total})` : 'Menunggu diperiksa'}>
      {items.length ? <ul className="-my-4 divide-y">{items.map(row => <Waiting key={row.id} row={row} />)}</ul> : <p className="text-sm text-muted-foreground">Tidak ada bukti yang menunggu.</p>}
    </Section>}</Load>
    <h2 className="text-lg font-semibold">Sudah diperiksa</h2>
    <DataTable mobileCards table={table} columns={columns} facets={facets} rowKey={row => row.id} searchPlaceholder="Cari nomor rumah atau nama…" empty="Belum ada bukti yang diperiksa."
      actions={row => <Actions row={row} />} />
  </div>
}

/** The proofs of one house, on its page. */
export const HouseProofs = ({ house }: { house: number }) => <Load<ListPage<ProofRow>> url={`/api/bukuwarga/proofs?house=${house}`}>{({ items }) => items.length === 0 ? null : <Section title="Bukti transfer">
  <Lines count={items.length} empty="">{items.map(row => <Line key={row.id} title={<span className="flex flex-wrap items-center gap-2">{longDate(row.at)}<Status row={row} /></span>} note={`${row.lines.map(line => line.label).join(', ')}${row.reason ? `. Alasan: ${row.reason}` : ''}`}>
    <Money value={row.total} /><Actions row={row} /></Line>)}</Lines></Section>}</Load>

const Photo = ({ row, className }: { row: ProofRow; className: string }) => <a href={photoUrl(row.photo)} target="_blank" rel="noreferrer" className="block shrink-0" aria-label={`Buka foto bukti rumah ${row.houseNumber}`}>
  <img src={photoUrl(row.photo)} alt="" loading="lazy" className={`rounded-md border bg-muted ${className}`} /></a>

function Waiting({ row }: { row: ProofRow }) {
  const { can } = useMe()
  const [open, setOpen] = useState<'approve' | 'reject' | null>(null)
  return <li className="flex flex-col gap-4 py-4 sm:flex-row">
    <Photo row={row} className="h-48 w-full object-cover sm:h-40 sm:w-32" />
    <div className="min-w-0 flex-1 space-y-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="break-words font-medium"><HouseLink id={row.houseId} number={row.houseNumber} /> · {row.headName}</span><Money value={row.total} className="text-lg font-semibold" /></div>
      <p className="text-muted-foreground">Ditransfer {longDate(row.transferDate)}. Dikirim {longDate(row.at)}.</p>
      <ul>{row.lines.map(line => <li key={keyOf(line)} className="flex justify-between gap-3"><span>{line.label}</span><Money value={line.amount} /></li>)}</ul>
      {row.note && <p className="break-words">Catatan warga: {row.note}</p>}
      {can('proofs') && <div className="flex flex-wrap gap-2 pt-1"><Button size="sm" onClick={() => setOpen('approve')}><Check />Periksa dan setujui</Button><Button size="sm" variant="outline" onClick={() => setOpen('reject')}><X />Tolak</Button></div>}
    </div>
    {open === 'approve' && <Approve row={row} onClose={() => setOpen(null)} />}
    {open === 'reject' && <FormDialog title={`Tolak bukti rumah ${row.houseNumber}?`} description="Alasannya terlihat oleh warga di halaman rumahnya." submit="Tolak" busyLabel="Menolak…" destructive onClose={() => setOpen(null)}
      onSubmit={async data => { await request(`/api/bukuwarga/proofs/${row.id}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Bukti ditolak.'); setOpen(null) }}>
      <Field label="Alasan" htmlFor="reason"><Input id="reason" name="reason" required maxLength={200} autoComplete="off" placeholder="Misalnya: uang belum masuk ke rekening" /></Field></FormDialog>}
  </li>
}

function Approve({ row, onClose }: { row: ProofRow; onClose: () => void }) {
  const { data: dues, error: loadError } = useQuery<HouseDues>({ queryKey: [`/api/bukuwarga/houses/${row.houseId}/dues`] })
  const [split, setSplit] = useState<Split | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const items = dues ? [...dues.payable, ...dues.ahead.flatMap(type => type.items), ...dues.later] : []
  const total = split ? splitLines(items, split).reduce((sum, line) => sum + line.amount, 0) : row.total
  async function save() {
    setBusy(true); setError('')
    try {
      const saved = await request<{ number: string }>(`/api/bukuwarga/proofs/${row.id}/approve`, 'POST', split ? { lines: splitLines(items, split) } : {})
      toast.success(`Pembayaran rumah ${row.houseNumber} tercatat.`, { description: `${saved.number}, ${rupiah(total)}` }); onClose()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={`Bukti rumah ${row.houseNumber}`} dirty={split !== null} busy={busy} submitLabel={`Setujui ${rupiah(total)}`} onSubmit={() => void save()}>
    <ErrorBox message={error || loadError?.message} />
    <Photo row={row} className="max-h-80 w-full object-contain" />
    <p className="text-sm">Ditransfer {longDate(row.transferDate)}, <Money value={row.total} className="font-semibold" />.</p>
    <fieldset className="space-y-2">
      <div className="flex items-center justify-between gap-2"><legend className="text-sm font-medium">Dipakai untuk</legend>
        <Button type="button" size="sm" variant="ghost" disabled={!dues} onClick={() => setSplit(split ? null : Object.fromEntries(row.lines.map(line => [keyOf(line), line.amount])))}>{split ? 'Pakai kiriman warga' : 'Ubah rincian'}</Button></div>
      {split ? <SplitList items={items} split={split} onChange={setSplit} />
        : <ul className="divide-y rounded-md border">{row.lines.map(line => <li key={keyOf(line)} className="flex justify-between gap-3 px-3 py-2 text-sm"><span>{line.label}</span><Money value={line.amount} /></li>)}</ul>}
    </fieldset>
    {total !== row.total && <Alert><AlertDescription>Rincian berjumlah {rupiah(total)}, sedangkan warga menulis {rupiah(row.total)}. Pastikan sama dengan uang yang masuk.</AlertDescription></Alert>}
  </FormSheet>
}
