/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, ExternalLink, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { customerNumber, type LeadRow, type LeadStatus } from '../contract'
import type { NichePack } from '../niches'
import { useLiveInbox } from './useLiveInbox'

const STATUSES: LeadStatus[] = ['new', 'contacted', 'sold', 'lost']

export default function LeadsPage() {
  useLiveInbox()
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<LeadRow | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'leads', statusFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams()
      if (statusFilter) qs.set('status', statusFilter)
      if (search.trim()) qs.set('q', search.trim())
      return request<{ items: LeadRow[]; niche: NichePack }>(`/api/sapabot/leads?${qs.toString()}`)
    },
  })

  async function changeStatus(id: string, status: LeadStatus) {
    try {
      await request(`/api/sapabot/leads/${encodeURIComponent(id)}`, 'PATCH', { status })
      toast.success('Status diperbarui.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui status.')
    }
  }

  const niche = data?.niche
  const items = data?.items ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title={niche?.recordPlural ?? 'Prospek'}
        description="Daftar calon pelanggan yang tercatat otomatis oleh SapaBot melalui percakapan."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/api/sapabot/leads/export" download>
              <Download className="mr-1.5 h-4 w-4" />
              Ekspor CSV
            </a>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Cari nama, kontak, atau kebutuhan…"
          className="w-full max-w-sm rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <Button size="sm" variant={!statusFilter ? 'default' : 'outline'} onClick={() => setStatusFilter('')}>
          Semua
        </Button>
        {STATUSES.map(st => (
          <Button
            key={st}
            size="sm"
            variant={statusFilter === st ? 'default' : 'outline'}
            onClick={() => setStatusFilter(st)}
          >
            {niche?.statusLabels[st] ?? st}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat prospek…</div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Users}
          title={`Belum ada ${(niche?.recordSingular ?? 'prospek').toLowerCase()}`}
          description="Saat pelanggan menyatakan minat beli atau reservasi, SapaBot akan mencatatnya di sini secara otomatis."
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {items.map(lead => (
            <div key={lead.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{lead.name || 'Tanpa nama'}</span>
                  <span className="text-xs text-muted-foreground">
                    {lead.contact || customerNumber(lead.channel_user_id || '-')}
                  </span>
                </div>
                <p className="text-sm">{lead.intent}</p>
                {lead.notes && <p className="text-xs text-muted-foreground">{lead.notes}</p>}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={lead.status}
                  onChange={e => changeStatus(lead.id, e.target.value as LeadStatus)}
                  className="rounded-md border bg-background px-2.5 py-1 text-xs"
                >
                  {STATUSES.map(st => (
                    <option key={st} value={st}>
                      {niche?.statusLabels[st] ?? st}
                    </option>
                  ))}
                </select>
                {lead.conversation_id && (
                  <Button asChild variant="ghost" size="icon" title="Buka di Kotak Masuk">
                    <Link to={`/app/inbox?c=${encodeURIComponent(lead.conversation_id)}`}>
                      <ExternalLink className="h-4 w-4" />
                    </Link>
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(lead)} aria-label="Hapus prospek">
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null) }}
        title="Hapus data prospek ini?"
        description="Data prospek yang dihapus tidak dapat dikembalikan."
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return
          await request(`/api/sapabot/leads/${encodeURIComponent(deleteTarget.id)}`, 'DELETE')
          toast.success('Prospek dihapus.')
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
