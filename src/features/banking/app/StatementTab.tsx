/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ClipboardPaste, Eye, EyeOff, HandCoins, Layers, Link2, Tags, Trash2, Undo2, Unlink, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { StatCard } from '@/ui/StatCard'
import { formatDate, sourceLink, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import { STATEMENT_STATUSES, STATUS_LABELS, type BankRule, type RuleApplied, type StatementLineRow, type StatementStatus, type StatementSummary } from '../contract'
import { CategorizeSheet } from './CategorizeSheet'
import { MatchSheet, paymentFromLine } from './MatchSheet'
import { StatementPaste } from './StatementPaste'

const FACET_IDS = ['status'] as const
// `tab` belongs to the account page; listing it keeps the page on this tab when the list rewrites the query.
const EXTRA = ['from', 'to', 'tab'] as const

const STATUS_VARIANT: Record<StatementStatus, 'default' | 'secondary' | 'outline'> = { new: 'default', categorized: 'secondary', matched: 'secondary', excluded: 'outline' }

/** The Mutasi bank tab of a cash or bank account: what was pasted from the bank, by status, with the statement's balance next to the books'. */
export function StatementTab({ account }: { account: Account }) {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const [pasting, setPasting] = useState(false)
  const [removing, setRemoving] = useState<{ kind: 'line' | 'batch'; line: StatementLineRow } | null>(null)
  const [undoing, setUndoing] = useState<StatementLineRow | null>(null)
  const [categorizing, setCategorizing] = useState<StatementLineRow[] | null>(null)
  const [matching, setMatching] = useState<StatementLineRow | null>(null)
  useReturnedSource()
  // Only new lines can be chosen (to categorize or exclude several at once); kept across pages and filters.
  const [selected, setSelected] = useState<Map<number, StatementLineRow>>(new Map())
  const table = useDataTable<StatementLineRow>({ endpoint: `/api/bank-statements/account/${account.id}`, facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const summary = useQuery<StatementSummary>({ queryKey: [`/api/bank-statements/summary?account=${account.id}`] }).data
  const rules = useQuery<{ items: BankRule[] }>({ queryKey: ['/api/bank-rules'] }).data?.items
  const [applying, setApplying] = useState(false)
  const usableRules = rules?.filter((rule) => rule.active && (rule.account_id === null || rule.account_id === account.id)).length ?? 0
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const tab = table.state.filters.status?.length === 1 ? table.state.filters.status[0]! : 'all'
  const signed = (value: number) => (value < 0 ? `−${format(-value)}` : `+${format(value)}`)

  const toggle = (line: StatementLineRow, on: boolean) => setSelected((current) => { const next = new Map(current); if (on) next.set(line.id, line); else next.delete(line.id); return next })
  const pageNew = (table.data?.items ?? []).filter((line) => line.status === 'new')
  const columns: Column<StatementLineRow>[] = [
    { id: 'select', header: '', className: 'w-8 pr-0', cell: (line) => line.status === 'new'
      ? <Checkbox checked={selected.has(line.id)} aria-label={`Pilih baris ${formatDate(line.date)}`} onCheckedChange={(value) => toggle(line, value === true)} /> : null },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden sm:table-cell', cell: (line) => <span className="whitespace-nowrap">{formatDate(line.date)}</span> },
    { id: 'description', header: 'Keterangan', cell: (line) => {
      const source = line.source_type && line.source_id !== null ? sourceLink(line.source_type, line.source_id) : null
      return <div className="min-w-0">
        <span className="block text-xs whitespace-nowrap text-muted-foreground sm:hidden">{formatDate(line.date)}</span>
        <span className="line-clamp-2 max-w-32 text-sm break-words whitespace-normal sm:max-w-80">{line.description}</span>
        {line.reference && <span className="block max-w-32 truncate text-xs text-muted-foreground sm:max-w-80">{line.reference}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          <Badge variant={STATUS_VARIANT[line.status]} className="md:hidden">{STATUS_LABELS[line.status]}</Badge>
          {line.broken && <span className="text-amber-700 dark:text-amber-400">Transaksinya berubah atau dihapus:</span>}
          {source && (source.href ? <Link className="text-muted-foreground underline-offset-2 hover:underline" to={source.href}>{line.source_number ?? source.label}</Link> : <span className="text-muted-foreground">{line.source_number ?? source.label}</span>)}
          {line.status === 'categorized' && line.rule_name && <span className="inline-flex items-center gap-0.5 text-muted-foreground"><Wand2 className="size-3" />{line.rule_name}</span>}
        </span>
      </div>
    } },
    { id: 'status', header: 'Status', className: 'hidden md:table-cell', cell: (line) => <Badge variant={STATUS_VARIANT[line.status]}>{STATUS_LABELS[line.status]}</Badge> },
    { id: 'amount', header: 'Jumlah', sortable: true, className: 'text-right', cell: (line) => <span className={`tabular-nums whitespace-nowrap ${line.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{signed(line.amount)}</span> },
    { id: 'balance', header: 'Saldo', className: 'hidden text-right lg:table-cell', cell: (line) => <span className="text-muted-foreground tabular-nums">{line.balance === null ? '—' : format(line.balance)}</span> },
  ]

  async function setAside(rows: StatementLineRow[]) {
    try {
      const { excluded } = await request<{ excluded: number }>('/api/bank-statements/exclude', 'POST', { lineIds: rows.map((line) => line.id) })
      toast.success(`${excluded} baris dikecualikan.`)
      setSelected(new Map())
    } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mengecualikan.') }
  }

  async function applyRules() {
    setApplying(true)
    try {
      const { categorized, skipped, reasons } = await request<RuleApplied>(`/api/bank-statements/apply-rules?account=${account.id}`, 'POST')
      if (categorized > 0) toast.success(`${categorized} baris dikategorikan oleh aturan.`)
      else if (skipped === 0) toast.info('Tidak ada baris Baru yang cocok dengan aturan.')
      if (skipped > 0) toast.warning(`${skipped} baris cocok dengan aturan tetapi tidak bisa dicatat: ${reasons.join(' ')}`)
      setSelected(new Map())
    } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal menerapkan aturan.') } finally { setApplying(false) }
  }

  async function lineAction(line: StatementLineRow, action: 'include' | 'uncategorize' | 'unmatch', done: string) {
    try { await request(`/api/bank-statements/lines/${line.id}/${action}`, 'POST'); toast.success(done) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal.') }
  }

  async function remove() {
    if (!removing) return
    if (removing.kind === 'line') {
      await request(`/api/bank-statements/lines/${removing.line.id}`, 'DELETE')
      toast.success('Baris mutasi dihapus.')
    } else {
      const { deleted } = await request<{ deleted: number }>(`/api/bank-statements/batches/${removing.line.batch_id}`, 'DELETE')
      toast.success(`${deleted} baris dari tempelan itu dihapus.`)
    }
  }

  // Compared on the statement's own last date, so later entries in the books do not show as a difference.
  const difference = summary && summary.balance !== null && summary.books_balance !== null ? summary.balance - summary.books_balance : null
  if (summary && summary.all === 0) return <>
    <EmptyState icon={ClipboardPaste} title="Belum ada mutasi" description="Salin mutasi rekening dari internet banking atau spreadsheet, lalu tempel di sini untuk dicocokkan dengan pembukuan."
      action={account.active ? <Button onClick={() => setPasting(true)}><ClipboardPaste />Tempel mutasi</Button> : undefined} />
    <StatementPaste accountId={account.id} accountName={account.name} open={pasting} onOpenChange={setPasting} />
  </>

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <StatCard label="Saldo menurut mutasi" loading={!summary} value={summary?.balance === null || summary?.balance === undefined ? '—' : format(summary.balance)}
        hint={summary?.balance_date ? `Baris terakhir ${formatDate(summary.balance_date)}` : 'Tempel kolom Saldo untuk melihatnya'} />
      <StatCard label="Saldo di pembukuan" loading={!summary} value={format(summary?.books_balance ?? account.balance)}
        hint={summary?.balance_date ? (difference ? <span className="text-destructive">Selisih {signed(difference)} per {formatDate(summary.balance_date)}</span> : `Sama per ${formatDate(summary.balance_date)}`) : 'Semua transaksi sampai hari ini'} />
      <StatCard label="Belum diproses" loading={!summary} value={summary ? String(summary.new) : '—'} hint="Baris berstatus Baru" />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Tabs className="min-w-0 max-w-full" value={tab} onValueChange={(id) => table.update({ filters: { ...table.state.filters, status: id === 'all' ? [] : [id] } })}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="all" className="flex-none">Semua{summary && <span className="text-xs text-muted-foreground tabular-nums">{summary.all}</span>}</TabsTrigger>
          {STATEMENT_STATUSES.map((status) => <TabsTrigger key={status} value={status} className="flex-none">
            {STATUS_LABELS[status]}{summary && <span className="text-xs text-muted-foreground tabular-nums">{summary[status]}</span>}
          </TabsTrigger>)}
        </TabsList>
      </Tabs>
      <div className="flex flex-wrap items-center gap-2">
        {account.active && usableRules > 0 && (summary?.new ?? 0) > 0 && <Button variant="outline" disabled={applying} onClick={() => void applyRules()}><Wand2 />Terapkan aturan</Button>}
        <Button variant="ghost" asChild><Link to="/app/banking/rules">Aturan bank</Link></Button>
        {account.active && <Button onClick={() => setPasting(true)}><ClipboardPaste />Tempel mutasi</Button>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal} onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
    </div>
    {(selected.size > 0 || pageNew.length > 0) && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2 text-sm">
      {selected.size > 0 ? <>
        <span className="px-1 font-medium">{selected.size} baris dipilih</span>
        <Button size="sm" onClick={() => setCategorizing([...selected.values()])}><Tags />Kategorikan</Button>
        <Button size="sm" variant="outline" onClick={() => void setAside([...selected.values()])}><EyeOff />Kecualikan</Button>
        <Button size="sm" variant="ghost" onClick={() => setSelected(new Map())}><X />Batal pilih</Button>
      </> : <Button size="sm" variant="ghost" onClick={() => setSelected(new Map(pageNew.map((line) => [line.id, line])))}>Pilih {pageNew.length} baris Baru di halaman ini</Button>}
    </div>}
    <DataTable table={table} columns={columns} rowKey={(line) => line.id} searchPlaceholder="Cari keterangan, referensi…" empty="Tidak ada baris mutasi di sini."
      actions={(line) => <RowActions label={`Aksi untuk baris ${formatDate(line.date)}`} actions={[
        ...(line.status === 'new' ? [
          { label: 'Cocokkan', icon: Link2, onSelect: () => setMatching(line) },
          { label: 'Kategorikan', icon: Tags, onSelect: () => setCategorizing([line]) },
          { label: line.amount > 0 ? 'Buat pembayaran diterima' : 'Buat pembayaran tagihan', icon: HandCoins, to: paymentFromLine(line, null) },
          { label: 'Kecualikan', icon: EyeOff, onSelect: () => void setAside([line]) },
        ] : []),
        ...(line.status === 'new' && line.broken ? [{ label: 'Lepas tautan lama', icon: Unlink, onSelect: () => void lineAction(line, 'unmatch', 'Tautan lama dilepas.') }] : []),
        ...(line.status === 'matched' ? [{ label: 'Lepas pencocokan', icon: Unlink, onSelect: () => void lineAction(line, 'unmatch', 'Pencocokan dilepas. Transaksinya tetap ada.') }] : []),
        ...(line.status === 'categorized' ? [{ label: 'Batalkan kategori', icon: Undo2, onSelect: () => setUndoing(line) }] : []),
        ...(line.status === 'excluded' ? [{ label: 'Ikutkan lagi', icon: Eye, onSelect: () => void lineAction(line, 'include', 'Baris diikutkan lagi.') }] : []),
      ]} danger={[
        ...(line.status === 'new' || line.status === 'excluded' ? [{ label: 'Hapus baris ini', icon: Trash2, onSelect: () => setRemoving({ kind: 'line', line }) }] : []),
        { label: 'Hapus seluruh tempelan ini', icon: Layers, onSelect: () => setRemoving({ kind: 'batch', line }) },
      ]} />} />
    <StatementPaste accountId={account.id} accountName={account.name} open={pasting} onOpenChange={setPasting} />
    <CategorizeSheet lines={categorizing ?? []} open={categorizing !== null} onClose={() => setCategorizing(null)}
      onDone={() => { setCategorizing(null); setSelected(new Map()) }} />
    <MatchSheet line={matching} onClose={() => setMatching(null)} onCategorize={(line) => { setMatching(null); setCategorizing([line]) }} />
    <ConfirmDialog open={undoing !== null} onOpenChange={(open) => { if (!open) setUndoing(null) }} destructive confirmLabel="Batalkan kategori"
      title="Batalkan kategori baris ini?" description={`Transaksi ${undoing?.source_number ?? ''} yang dibuat dari baris ini dihapus, dan baris kembali berstatus Baru.`}
      onConfirm={async () => { await request(`/api/bank-statements/lines/${undoing!.id}/uncategorize`, 'POST'); toast.success('Kategori dibatalkan.') }} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={removing?.kind === 'batch' ? 'Hapus seluruh tempelan ini?' : 'Hapus baris mutasi ini?'}
      description={removing?.kind === 'batch' ? 'Semua baris yang ditempel bersama baris ini ikut dihapus. Tidak bisa bila ada yang sudah dikategorikan atau dicocokkan. Pembukuan tidak berubah.' : 'Baris ini hilang dari daftar mutasi. Pembukuan tidak berubah.'}
      onConfirm={remove} />
  </div>
}

/**
 * Back from a payment created from a line (`?match=<line>&source=<type>:<id>`, see `paymentFromLine`): matches the line
 * to what was saved, says how it went, and takes the two parameters off the address.
 */
function useReturnedSource() {
  const [params, setParams] = useSearchParams()
  const done = useRef<string | null>(null)
  const lineId = params.get('match')
  const source = params.get('source')
  useEffect(() => {
    if (!lineId || done.current === `${lineId}/${source}`) return
    done.current = `${lineId}/${source}`
    const clear = () => setParams((current) => { const next = new URLSearchParams(current); next.delete('match'); next.delete('source'); return next }, { replace: true })
    const found = source ? /^([a-z_]+):(\d+)$/.exec(source) : null
    if (!found) return clear()
    request(`/api/bank-statements/lines/${lineId}/match`, 'POST', { sourceType: found[1], sourceId: Number(found[2]) })
      .then(() => toast.success('Pembayaran disimpan dan dicocokkan dengan mutasi.'))
      .catch((problem: unknown) => toast.error(`Pembayaran tersimpan, tetapi belum dicocokkan: ${problem instanceof Error ? problem.message : 'gagal'}`))
      .finally(clear)
  }, [lineId, source, setParams])
}
