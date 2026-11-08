/** @jsxImportSource react */
import type { InvoiceRow, InvoiceStatus } from '@/features/invoices/contract'
import type { Merchant } from '@/features/merchants/contract'
import { MerchantFrame } from '@/features/merchants/app/MerchantFrame'
import { dateTime, rupiah } from '@/features/merchants/app/format'
import { Badge } from '@/ui/components/badge'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  pending: { label: 'Menunggu', variant: 'outline' },
  paid: { label: 'Lunas', variant: 'default' },
  expired: { label: 'Kedaluwarsa', variant: 'secondary' },
  cancelled: { label: 'Dibatalkan', variant: 'secondary' },
}

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: Object.entries(INVOICE_STATUS).map(([value, { label }]) => ({ value, label })) }]
const FACET_IDS = FACETS.map((facet) => facet.id)

const columns: Column<InvoiceRow>[] = [
  { id: 'label', header: 'Label', className: 'max-w-64', cell: (invoice) => <div className="min-w-0"><p className="truncate font-medium">{invoice.label || <span className="text-muted-foreground">Tanpa label</span>}</p><p className="truncate font-mono text-xs text-muted-foreground">{invoice.id}</p></div> },
  { id: 'total', header: 'Nominal', sortable: true, cell: (invoice) => <div><p className="font-medium tabular-nums">{rupiah.format(invoice.total)}</p><p className="text-xs text-muted-foreground tabular-nums">{rupiah.format(invoice.base_amount)} + kode {invoice.unique_code}</p></div> },
  { id: 'status', header: 'Status', sortable: true, cell: (invoice) => <Badge variant={INVOICE_STATUS[invoice.status].variant}>{INVOICE_STATUS[invoice.status].label}</Badge> },
  { id: 'created_at', header: 'Dibuat', sortable: true, cell: (invoice) => <span className="text-muted-foreground">{dateTime.format(invoice.created_at)}</span> },
  { id: 'paid_at', header: 'Lunas / berlaku sampai', cell: (invoice) => <span className="text-muted-foreground">{invoice.paid_at ? dateTime.format(invoice.paid_at) : invoice.status === 'pending' ? `s.d. ${dateTime.format(invoice.expires_at)}` : '—'}</span> },
]

/** `/app/merchants/:id/invoices`. Invoices are created by the merchant's server through the API; this page monitors them. */
export default function InvoiceListRoute() {
  return <MerchantFrame>{(merchant) => <InvoiceList merchant={merchant} />}</MerchantFrame>
}

function InvoiceList({ merchant }: { merchant: Merchant }) {
  const table = useDataTable<InvoiceRow>({ endpoint: `/api/merchants/${merchant.id}/invoices`, facets: FACET_IDS, defaultSort: '-created_at' })
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">Tagihan dibuat server Anda lewat API. Status lunas tercatat sendiri saat pembayaran cocok.</p>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(invoice) => invoice.id} searchPlaceholder="Cari label…" empty="Belum ada tagihan." />
  </div>
}
