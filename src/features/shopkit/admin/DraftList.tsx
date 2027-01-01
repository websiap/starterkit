/** @jsxImportSource react */
// Order > Draft (`/admin/order/draft/list`): orders staff put together by hand and have not set yet.
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { FileText, Loader2, Plus } from 'lucide-react'
import type { DraftRow } from '@/features/shopkit/draft'
import { rupiah } from '@/features/shopkit/format'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'
import { ORDER_LINKS, SectionNav } from './SectionNav'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function DraftList() {
  const navigate = useNavigate()
  const { data, error } = useQuery<DraftRow[]>({ queryKey: ['/api/admin/shopkit/drafts'] })
  return <div className="space-y-6">
    <PageHeader title="Draft" description="Order yang dibuat staf, misalnya dari pesanan lewat chat. Tetapkan Order menjadikannya order."
      actions={<Button asChild><Link to="/admin/order/draft/new"><Plus />Buat Draft</Link></Button>} />
    <SectionNav links={ORDER_LINKS} label="Order" />
    {error ? <EmptyState title="Gagal memuat draft" description={error.message} />
      : !data ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.length === 0 ? <EmptyState icon={FileText} title="Belum ada draft" description="Buat draft untuk mencatat pesanan yang masuk lewat chat atau telepon." />
      : <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-muted-foreground"><tr>
            <th className="px-3 py-2 font-medium sm:px-4">Draft</th><th className="hidden px-4 py-2 font-medium sm:table-cell">Pembeli</th>
            <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Barang</th><th className="px-3 py-2 text-right font-medium sm:px-4">Total</th>
            <th className="hidden px-4 py-2 font-medium md:table-cell">Diubah</th>
          </tr></thead>
          <tbody className="divide-y">{data.map((d) => <tr key={d.number} className="cursor-pointer hover:bg-muted/40" onClick={() => void navigate(`/admin/order/draft/edit/${d.number}`)}>
            <td className="px-3 py-2 sm:px-4 sm:py-2.5">
              <Link className="font-medium hover:underline" to={`/admin/order/draft/edit/${d.number}`} onClick={(e) => e.stopPropagation()}>#{d.number}</Link>
              <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground sm:hidden">
                <p className="break-words">{d.name || 'Belum diisi'}</p>
                <p>{d.items} barang</p>
              </div>
            </td>
            <td className="hidden px-4 py-2.5 sm:table-cell">{d.name || <span className="text-muted-foreground">Belum diisi</span>}</td>
            <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{d.items}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums sm:px-4 sm:py-2.5 sm:align-middle">{d.total === null ? <span className="text-muted-foreground">Belum ada ongkir</span> : rupiah(d.total)}</td>
            <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">{time.format(new Date(d.updatedAt))}{d.actor && ` · ${d.actor}`}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </div>
}
