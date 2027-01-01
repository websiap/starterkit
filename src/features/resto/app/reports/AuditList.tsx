/** @jsxImportSource react */
import { useInfiniteQuery } from '@tanstack/react-query'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { AuditPage } from '../../contract'
import { ResponsiveTable } from '../MobileCards'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const ACTION_LABELS: Record<string, string> = {
  'bill.create': 'Buat pesanan',
  'bill.submit': 'Kirim pesanan',
  'bill.mode': 'Ubah cara bayar',
  'bill.table': 'Pindah meja',
  'bill.split': 'Pisah pesanan',
  'bill.discount': 'Beri diskon',
  'bill.refund': 'Refund pesanan',
  'bill.discount_remove': 'Hapus diskon',
  'bill.settle': 'Pembayaran lunas',
  'bill.close': 'Tutup nota',
  'bill.cancel': 'Batalkan pesanan',
  'item.cancel': 'Batalkan item',
  'item.void': 'Void item',
  'item.void_paid': 'Void setelah bayar',
  'table.create': 'Tambah meja',
  'table.update': 'Ubah meja',
  'table.archive': 'Arsipkan meja',
  'table.restore': 'Aktifkan meja',
  'table.release': 'Lepas meja',
  'shift.open': 'Buka shift',
  'shift.close': 'Tutup shift',
  'shift.force_close': 'Tutup paksa shift',
  'shift.cash_in': 'Kas masuk',
  'shift.cash_out': 'Kas keluar',
  'product.create': 'Tambah produk',
  'product.update': 'Ubah produk',
  'product.archive': 'Arsipkan produk',
  'product.restore': 'Aktifkan produk',
  'category.create': 'Tambah kategori',
  'category.update': 'Ubah kategori',
  'category.archive': 'Arsipkan kategori',
  'category.restore': 'Aktifkan kategori',
  'modifier.create': 'Tambah pilihan tambahan',
  'modifier.update': 'Ubah pilihan tambahan',
  'modifier.archive': 'Arsipkan pilihan tambahan',
  'modifier.restore': 'Aktifkan pilihan tambahan',
  'menu.price': 'Ubah harga menu',
  'menu.route': 'Ubah tujuan dapur',
  'menu.publish': 'Jual menu',
  'menu.unpublish': 'Hentikan jual menu',
  'menu.available': 'Menu tersedia',
  'menu.unavailable': 'Menu habis',
  'menu.modifier_price': 'Ubah harga pilihan',
  'menu.modifier_available': 'Pilihan tersedia',
  'menu.modifier_unavailable': 'Pilihan habis',
  'station.create': 'Tambah stasiun',
  'station.update': 'Ubah stasiun',
  'station.archive': 'Arsipkan stasiun',
  'station.restore': 'Aktifkan stasiun',
  'outlet.create': 'Tambah outlet',
  'outlet.update': 'Ubah outlet',
  'outlet.timezone': 'Ubah zona waktu',
  'outlet.archive': 'Nonaktifkan outlet',
  'outlet.restore': 'Aktifkan outlet',
  'outlet.flow': 'Ubah alur pesanan',
  'outlet.receipt': 'Ubah teks struk',
  'outlet.charges': 'Ubah biaya dan diskon',
  'screen.pair': 'Pasang layar',
  'screen.update': 'Ubah layar',
  'screen.revoke': 'Cabut layar',
}

/** The audit trail at `url`, newest first, with a button for older entries. */
export default function AuditList({ url, showOutlet }: { url: string; showOutlet: boolean }) {
  const audit = useInfiniteQuery<AuditPage, Error, { pages: AuditPage[] }, string[], number | null>({
    queryKey: [url], initialPageParam: null,
    queryFn: ({ pageParam }) => request<AuditPage>(`${url}${url.includes('?') ? '&' : '?'}limit=50${pageParam === null ? '' : `&before=${pageParam}`}`),
    getNextPageParam: (last) => last.nextBefore,
  })
  const rows = audit.data?.pages.flatMap((p) => p.rows) ?? []
  return <div className="space-y-3">
    {audit.isPending && <Skeleton className="h-40 w-full" />}
    {audit.isError && <Alert variant="destructive" role="alert"><AlertDescription>{audit.error.message}</AlertDescription></Alert>}
    {audit.data && <ResponsiveTable
      rows={rows}
      rowKey={(r) => r.id}
      empty="Belum ada aktivitas tercatat."
      cardTitle={(r) => <div className="font-medium" title={r.action}>{ACTION_LABELS[r.action] ?? r.action}</div>}
      cardSubtitle={(r) => <div className="text-xs text-muted-foreground">{when.format(new Date(r.at))}</div>}
      cardFields={[
        { id: 'outlet', label: 'Outlet', className: 'font-mono text-xs', show: () => showOutlet, cell: (r) => r.outletCode ?? '—' },
        { id: 'actor', label: 'Oleh', cell: (r) => r.actorName },
        { id: 'detail', label: 'Rincian', cell: (r) => r.detail ?? (r.entityId ? `${r.entity} ${r.entityId}` : r.entity) },
        { id: 'reason', label: 'Alasan', className: 'text-muted-foreground', show: (r) => Boolean(r.reason), cell: (r) => r.reason ?? '' },
      ]}
      columns={[
        { id: 'at', header: 'Waktu', cellClassName: 'whitespace-nowrap text-muted-foreground', cell: (r) => when.format(new Date(r.at)) },
        ...(showOutlet ? [{ id: 'outlet', header: 'Outlet', cellClassName: 'font-mono text-xs', cell: (r: AuditPage['rows'][number]) => r.outletCode ?? '—' }] : []),
        { id: 'actor', header: 'Oleh', cell: (r) => r.actorName },
        { id: 'action', header: 'Aktivitas', cellClassName: 'font-medium', cell: (r) => <span title={r.action}>{ACTION_LABELS[r.action] ?? r.action}</span> },
        { id: 'detail', header: 'Rincian', cell: (r) => r.detail ?? (r.entityId ? `${r.entity} ${r.entityId}` : r.entity) },
        { id: 'reason', header: 'Alasan', cellClassName: 'text-muted-foreground', cell: (r) => r.reason ?? '' },
      ]}
    />}
    {audit.hasNextPage && <Button variant="outline" disabled={audit.isFetchingNextPage} onClick={() => void audit.fetchNextPage()}>{audit.isFetchingNextPage ? 'Memuat…' : 'Muat yang lebih lama'}</Button>}
  </div>
}
