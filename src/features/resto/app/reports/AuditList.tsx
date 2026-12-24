/** @jsxImportSource react */
import { useInfiniteQuery } from '@tanstack/react-query'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { AuditPage } from '../../contract'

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
    {audit.data && <Table>
      <TableHeader><TableRow><TableHead>Waktu</TableHead>{showOutlet && <TableHead>Outlet</TableHead>}<TableHead>Oleh</TableHead><TableHead>Aktivitas</TableHead><TableHead>Rincian</TableHead><TableHead>Alasan</TableHead></TableRow></TableHeader>
      <TableBody>
        {!rows.length && <TableRow><TableCell colSpan={showOutlet ? 6 : 5} className="text-center text-muted-foreground">Belum ada aktivitas tercatat.</TableCell></TableRow>}
        {rows.map((r) => <TableRow key={r.id}>
          <TableCell className="whitespace-nowrap text-muted-foreground">{when.format(new Date(r.at))}</TableCell>
          {showOutlet && <TableCell className="font-mono text-xs">{r.outletCode ?? '—'}</TableCell>}
          <TableCell>{r.actorName}</TableCell>
          <TableCell className="font-medium" title={r.action}>{ACTION_LABELS[r.action] ?? r.action}</TableCell>
          <TableCell>{r.detail ?? (r.entityId ? `${r.entity} ${r.entityId}` : r.entity)}</TableCell>
          <TableCell className="text-muted-foreground">{r.reason ?? ''}</TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}
    {audit.hasNextPage && <Button variant="outline" disabled={audit.isFetchingNextPage} onClick={() => void audit.fetchNextPage()}>{audit.isFetchingNextPage ? 'Memuat…' : 'Muat yang lebih lama'}</Button>}
  </div>
}
