/** @jsxImportSource react */
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { METHOD_LABEL, longDate, type PaymentRow } from '../contract'
import { Money, MonthSelect } from './bits'
import { useMe } from './me'
import { HouseLink, PaymentActions, PaymentForm, VoidedBadge } from './pay'

const FACETS = ['metode'], EXTRA = ['bulan']
const facets: Facet[] = [{ id: 'metode', title: 'Cara bayar', options: [{ value: 'tunai', label: 'Tunai' }, { value: 'transfer', label: 'Transfer' }] }]
const columns: Column<PaymentRow>[] = [
  { id: 'date', header: 'Tanggal', sortable: true, cell: row => <div className="whitespace-nowrap">{longDate(row.date)}<div className="text-xs text-muted-foreground">{row.number}</div></div> },
  { id: 'house', header: 'Rumah', className: 'max-w-48', cell: row => <><HouseLink id={row.houseId} number={row.houseNumber} /><div className="break-words text-xs text-muted-foreground sm:truncate">{row.headName}</div></> },
  { id: 'total', header: 'Jumlah', sortable: true, cell: row => <div className="flex flex-wrap items-center gap-2"><Money value={row.total} className={row.voided ? 'text-muted-foreground line-through' : ''} />{row.voided && <VoidedBadge />}</div> },
  { id: 'summary', header: 'Untuk', className: 'min-w-56 whitespace-normal', cell: row => row.summary },
  { id: 'method', header: 'Cara bayar', cell: row => METHOD_LABEL[row.method] },
]

export default function Payments() {
  const table = useDataTable<PaymentRow>({ endpoint: '/api/bukuwarga/payments', facets: FACETS, defaultSort: '-date', extra: EXTRA })
  const { can, today } = useMe()
  const [adding, setAdding] = useState(false)
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/iuran', label: 'Papan iuran' }} title="Pembayaran" description="Pembayaran yang salah dibatalkan dengan alasan, tidak dihapus."
      actions={can('dues') && <Button onClick={() => setAdding(true)}><Plus />Catat pembayaran</Button>} />
    <DataTable mobileCards table={table} columns={columns} facets={facets} rowKey={row => row.id} actions={row => <PaymentActions row={row} />} toolbar={today && <MonthSelect all today={today} value={table.extra.bulan ?? ''} onChange={bulan => table.setExtra({ bulan })} />} searchPlaceholder="Cari nomor, rumah, atau nama…" empty="Belum ada pembayaran pada bulan ini." />
    {adding && <PaymentForm onClose={() => setAdding(false)} />}
  </div>
}
