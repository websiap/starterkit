/** @jsxImportSource react */
import { Inbox as InboxIcon, Plus } from 'lucide-react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'

/** `/app`, the staff landing page (a link to /admin is a plain `<a>`: the two areas are separate SPAs). The Inbox itself comes in phase 3; until then it asks for the first product. */
export default function Inbox() {
  const { user } = useOutletContext<Workspace>()
  const { data: products } = useQuery<ProductSummary[]>({ queryKey: ['/api/feedback/products'] })
  if (!products) return <p role="status">Memuat…</p>
  return <div className="space-y-6">
    <PageHeader title="Inbox" description="Percakapan dari widget semua produk." />
    {products.length === 0
      ? user.role === 'admin'
        ? <EmptyState icon={Plus} title="Buat produk pertama" description="Produk punya portal masukan, pusat bantuan, dan widget sendiri."
            action={<Button asChild><a href="/admin/feedback/produk?baru=1">Buat produk</a></Button>} />
        : <EmptyState icon={InboxIcon} title="Belum ada produk" description="Pengelola belum membuat produk. Hubungi Pengelola tim." />
      : <EmptyState icon={InboxIcon} title="Belum ada percakapan" description="Percakapan dari widget akan muncul di sini." />}
  </div>
}
