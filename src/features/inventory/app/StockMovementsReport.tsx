/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells } from '@/ui/ReportTable'
import { request } from '@/ui/shared'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import type { ItemHit } from '@/features/items/contract'
import type { ItemMovements } from '../contract'
import { MOVEMENT_COLUMNS, movementFormat, movementRows } from './StockMovements'

/** /app/reports/stock-movements?item=: every movement of one inventory item in a period, with the balance after each. */
export default function StockMovementsReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const itemId = Number(report.params.get('item'))
  const chosen = Number.isSafeInteger(itemId) && itemId > 0 ? itemId : null
  const { data, isPending, error, refetch } = useQuery<ItemMovements>({ queryKey: [`/api/inventory/reports/movements?item=${chosen}&${report.query}`], enabled: chosen !== null, placeholderData: (previous) => previous })

  const rows = data ? movementRows(data) : []
  const show = movementFormat(format)
  const search = async (q: string): Promise<ComboboxOption[]> =>
    (await request<{ items: ItemHit[] }>(`/api/items/search?${new URLSearchParams({ q })}`)).items.filter((hit) => hit.kind === 'inventory').map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  const setItem = (id: string | null) => report.setParams((current) => { const next = new URLSearchParams(current); if (id) next.set('item', id); else next.delete('item'); return next }, { replace: true })

  return <div className="space-y-6">
    <PageHeader title="Mutasi barang" description="Setiap barang masuk dan keluar dari satu barang, dengan saldo jumlah dan nilai sesudahnya." />
    <ReportToolbar report={report} title={`Mutasi barang${data ? ` ${data.item.name}` : ''}`} landscape numeric={(column) => column > 0} cells={() => reportCells(MOVEMENT_COLUMNS, rows, show, 'Mutasi')}
      notes={data ? [data.item.name] : []}>
      <Combobox className="w-64" value={data && chosen === data.item.id ? { value: String(data.item.id), label: data.item.name } : null} placeholder="Pilih barang" aria-label="Barang" search={search}
        onChange={(option) => setItem(option?.value ?? null)} />
    </ReportToolbar>
    {chosen === null ? <EmptyState title="Pilih barang." description="Pilih barang persediaan untuk melihat mutasinya." />
      : isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat mutasi barang." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <>
        <ReportTable columns={MOVEMENT_COLUMNS} rows={rows} format={show} labelHeader="Mutasi" empty="Tidak ada mutasi." />
        {data!.truncated && <p className="text-xs text-muted-foreground">Periode ini punya lebih banyak mutasi; yang tampil hanya yang terbaru. Persempit periodenya.</p>}
      </>}
  </div>
}
