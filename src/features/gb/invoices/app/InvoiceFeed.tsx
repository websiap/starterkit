/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { InvoiceFeedRow } from '@/features/gb/invoices/contract'
import type { Merchant } from '@/features/gb/merchants/contract'
import { dateTime, rupiah } from '@/features/gb/merchants/app/format'
import { INVOICE_FACETS, InvoiceCard, LiveBadge, invoiceRefresh } from '@/features/gb/invoices/app/InvoiceList'
import { INVOICE_STATUS, InvoiceSheet } from '@/features/gb/invoices/app/InvoiceSheet'
import { Badge } from '@/ui/components/badge'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'

const FACET_IDS = ['merchant', ...INVOICE_FACETS.map((facet) => facet.id)]

/** `/admin/invoices`: every merchant's invoices in one list. Creating invoices stays on each merchant's own page. */
export default function InvoiceFeed() {
  const table = useDataTable<InvoiceFeedRow>({ endpoint: '/api/admin/invoices', facets: FACET_IDS, defaultSort: '-created_at', refresh: invoiceRefresh })
  const { data: merchants } = useQuery<Merchant[]>({ queryKey: ['/api/admin/merchants'] })
  const [open, setOpen] = useState<InvoiceFeedRow | null>(null)
  const facets = useMemo<Facet[]>(() => [
    { id: 'merchant', title: 'Merchant', options: (merchants ?? []).map((merchant) => ({ value: merchant.id, label: merchant.name })) },
    ...INVOICE_FACETS,
  ], [merchants])

  const columns: Column<InvoiceFeedRow>[] = [
    { id: 'label', header: 'Label', className: 'max-w-64', cell: (invoice) => <button type="button" onClick={() => setOpen(invoice)} className="block min-w-0 max-w-full text-left">
      <span className="block truncate font-medium hover:text-primary hover:underline">{invoice.label || <span className="text-muted-foreground">Tanpa label</span>}</span>
      <span className="block truncate font-mono text-xs text-muted-foreground">{invoice.id}</span>
    </button> },
    { id: 'merchant', header: 'Merchant', className: 'max-w-48', cell: (invoice) => <Link className="block truncate hover:underline" to={`/admin/merchants/${invoice.merchant_id}/invoices`}>{invoice.merchant_name}</Link> },
    { id: 'total', header: 'Nominal', sortable: true, cell: (invoice) => <div><p className="font-medium tabular-nums">{rupiah.format(invoice.total)}</p><p className="text-xs text-muted-foreground tabular-nums">{rupiah.format(invoice.base_amount)} + kode {invoice.unique_code}</p></div> },
    { id: 'status', header: 'Status', sortable: true, cell: (invoice) => <div className="flex flex-wrap gap-1"><Badge variant={INVOICE_STATUS[invoice.status].variant}>{INVOICE_STATUS[invoice.status].label}</Badge>{invoice.created_via === 'dashboard' && <Badge variant="secondary">Manual</Badge>}</div> },
    { id: 'created_at', header: 'Dibuat', sortable: true, cell: (invoice) => <span className="text-muted-foreground">{dateTime.format(invoice.created_at)}</span> },
    { id: 'paid_at', header: 'Lunas / berlaku sampai', cell: (invoice) => <span className="text-muted-foreground">{invoice.paid_at ? dateTime.format(invoice.paid_at) : invoice.status === 'pending' ? `s.d. ${dateTime.format(invoice.expires_at)}` : '—'}</span> },
  ]

  return <div className="space-y-4">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Tagihan</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">Semua tagihan dari semua merchant. Untuk membuat tagihan manual atau melihat panduan API, buka halaman tagihan merchant yang bersangkutan.</p>
      <LiveBadge />
    </div>
    <DataTable table={table} columns={columns} facets={facets} rowKey={(invoice) => invoice.id} searchPlaceholder="Cari label atau merchant…" empty="Belum ada tagihan."
      mobileCards={(invoice) => <InvoiceCard invoice={invoice} merchant={{ id: invoice.merchant_id, name: invoice.merchant_name }} onOpen={() => setOpen(invoice)} />} />
    <InvoiceSheet merchantId={open?.merchant_id ?? null} id={open?.id ?? null} onClose={() => setOpen(null)} />
  </div>
}
