/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, ExternalLink, LifeBuoy } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { TicketRow } from '../contract'
import { useLiveInbox } from './useLiveInbox'

const CATEGORY_LABEL: Record<string, string> = {
  billing: 'Tagihan / Refund',
  product: 'Produk',
  complaint: 'Komplain',
  other: 'Lainnya',
}

export default function TicketsPage() {
  useLiveInbox()
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all')

  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'tickets', statusFilter],
    queryFn: () => {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : ''
      return request<{ items: TicketRow[] }>(`/api/sapabot/tickets${qs}`)
    },
  })

  async function resolve(id: string) {
    try {
      await request(`/api/sapabot/tickets/${encodeURIComponent(id)}/resolve`, 'POST', {})
      toast.success('Tiket ditandai selesai.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyelesaikan tiket.')
    }
  }

  const items = data?.items ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tiket Eskalasi"
        description="Daftar percakapan yang membutuhkan penanganan langsung dari tim manusia."
      />

      <div className="flex gap-2">
        {(
          [
            ['all', 'Semua'],
            ['open', 'Terbuka'],
            ['resolved', 'Selesai'],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} size="sm" variant={statusFilter === k ? 'default' : 'outline'} onClick={() => setStatusFilter(k)}>
            {label}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat tiket…</div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title="Tidak ada tiket"
          description="Ketika pelanggan meminta berbicara dengan manusia atau mengajukan komplain, tiket akan muncul di sini."
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {items.map(t => (
            <div key={t.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={t.status === 'open' ? 'warning' : 'success'}>
                    {t.status === 'open' ? 'Terbuka' : 'Selesai'}
                  </Badge>
                  <Badge variant="secondary">{CATEGORY_LABEL[t.category] ?? t.category}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(t.created_at).toLocaleString('id-ID')}
                  </span>
                </div>
                <p className="text-sm font-medium">{t.summary}</p>
                {t.status === 'resolved' && t.resolved_by_name && (
                  <p className="text-xs text-muted-foreground">Diselesaikan oleh {t.resolved_by_name}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {t.conversation_id && (
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/app/inbox?c=${encodeURIComponent(t.conversation_id)}`}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      Buka Chat
                    </Link>
                  </Button>
                )}
                {t.status === 'open' && (
                  <Button size="sm" onClick={() => resolve(t.id)}>
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                    Selesaikan
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
