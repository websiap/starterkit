/** @jsxImportSource react */
// Laporan > Riwayat Email (`/admin/report/email`): every email in the outbox (kept 30 days), with tabs by status, its
// kind (STAF, Pembeli, Tes), the order it is about, and the whole message in a side sheet.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AdminLink } from './RequireAccess'
import { Link } from 'react-router-dom'
import { Eye, Loader2 } from 'lucide-react'
import type { EmailLogDetail, EmailLogRow } from '@/features/shopkit/email-templates'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { REPORT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/email-log'
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const TABS = [{ value: '', label: 'Semua' }, { value: 'sent', label: 'Terkirim' }, { value: 'pending', label: 'Menunggu' }, { value: 'failed', label: 'Gagal' }]
const STATUS: Record<EmailLogRow['status'], { label: string; variant: 'default' | 'secondary' | 'destructive' }> = {
  sent: { label: 'Terkirim', variant: 'default' }, pending: { label: 'Menunggu', variant: 'secondary' }, sending: { label: 'Menunggu', variant: 'secondary' }, failed: { label: 'Gagal', variant: 'destructive' },
}
const KIND: Record<EmailLogRow['kind'], string | null> = { staff: 'STAF', buyer: null, test: 'TES', other: null }

export default function EmailLog() {
  const table = useDataTable<EmailLogRow>({ endpoint: API, facets: [], defaultSort: '-created_at', extra: ['status'] as const })
  const status = table.extra.status ?? ''
  const [open, setOpen] = useState<number | null>(null)
  const columns: Column<EmailLogRow>[] = [
    { id: 'to', header: 'Penerima', className: 'max-w-64', cell: (m) => <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="break-words sm:truncate">{m.to}</span>{KIND[m.kind] && <Badge variant="outline" className="shrink-0">{KIND[m.kind]}</Badge>}</div> },
    { id: 'subject', header: 'Subjek', className: 'max-w-96', cell: (m) => <div className="min-w-0">
      <button type="button" className="block max-w-full break-words text-left font-medium hover:text-primary hover:underline sm:truncate" onClick={() => setOpen(m.id)}>{m.subject}</button>
      <p className="break-words text-xs text-muted-foreground sm:truncate">{[m.template, m.order && `#${m.order}`].filter(Boolean).join(' · ') || '–'}</p></div> },
    { id: 'status', header: 'Status', cell: (m) => <Badge variant={STATUS[m.status].variant}>{STATUS[m.status].label}</Badge> },
    { id: 'created_at', header: 'Waktu', sortable: true, cell: (m) => <span className="text-muted-foreground sm:whitespace-nowrap">{date.format(m.sentAt ?? m.createdAt)}</span> },
  ]
  return <div className="space-y-6">
    <PageHeader title="Riwayat Email" description="Email yang dikirim toko dalam 30 hari terakhir." />
    <SectionNav links={REPORT_LINKS} label="Laporan" />
    <div role="tablist" aria-label="Status email" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {TABS.map((t) => <Button key={t.value} role="tab" aria-selected={status === t.value} size="sm" className="shrink-0"
        variant={status === t.value ? 'secondary' : 'ghost'} onClick={() => table.setExtra({ status: t.value })}>{t.label}</Button>)}
    </div>
    <DataTable table={table} columns={columns} rowKey={(m) => m.id} mobileCards searchPlaceholder="Cari penerima atau subjek…" empty="Belum ada email di sini."
      actions={(m) => <Button variant="ghost" size="icon" aria-label={`Lihat email ke ${m.to}`} onClick={() => setOpen(m.id)}><Eye /></Button>} />
    <Sheet open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null) }}>
      <SheetContent className="w-full sm:max-w-xl">{open !== null && <Detail id={open} />}</SheetContent>
    </Sheet>
  </div>
}

function Detail({ id }: { id: number }) {
  const { data, error } = useQuery<EmailLogDetail>({ queryKey: [`${API}/${id}`] })
  if (error) return <SheetHeader><SheetTitle>Email tidak ditemukan</SheetTitle><SheetDescription>{error.message}</SheetDescription></SheetHeader>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const s = STATUS[data.status]
  return <div className="flex h-full flex-col overflow-hidden">
    <SheetHeader>
      <SheetTitle className="pr-6">{data.subject}</SheetTitle>
      <SheetDescription>Ke {data.to}{data.template && ` · ${data.template}`}</SheetDescription>
    </SheetHeader>
    <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Status</dt><dd><Badge variant={s.variant}>{s.label}</Badge></dd>
        <dt className="text-muted-foreground">Dibuat</dt><dd>{date.format(data.createdAt)}</dd>
        {data.sentAt && <><dt className="text-muted-foreground">Terkirim</dt><dd>{date.format(data.sentAt)}</dd></>}
        <dt className="text-muted-foreground">Percobaan</dt><dd>{data.attempts}</dd>
        {data.order && <><dt className="text-muted-foreground">Order</dt><dd><AdminLink className="text-primary hover:underline" to={`/admin/order/detail/${encodeURIComponent(data.order)}`}>#{data.order}</AdminLink></dd></>}
        {data.lastError && <><dt className="text-muted-foreground">Galat terakhir</dt><dd className="break-words text-destructive">{data.lastError}</dd></>}
      </dl>
      <pre className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-sans text-sm">{data.text}</pre>
    </div>
  </div>
}
