/** @jsxImportSource react */
// The administrator's campaign list (INVENTORY 2.1): every campaign of the organization, with its lifecycle and
// visibility, the categories it sits in ("Kelola kategori"), and the way in: create, duplicate, open the workspace.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, MoreHorizontal, Plus, Tags } from 'lucide-react'
import { toast } from 'sonner'
import { CAMPAIGN_STATUS, showDeadline, type CampaignRow, type Category } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { request } from '@/ui/shared'
import { CategoryManager } from './CategoryManager'
import { CreateCampaignDialog } from './CreateCampaign'

const STATUS_FACET: Facet = {
  id: 'status',
  title: 'Status',
  options: Object.entries(CAMPAIGN_STATUS).map(([value, { label }]) => ({ value, label })),
}

export default function Kampanye() {
  const navigate = useNavigate()
  const table = useDataTable<CampaignRow>({ endpoint: '/api/admin/kampanye', facets: ['status', 'category'], defaultSort: '-updated_at' })
  const { data: categoryData } = useQuery<{ categories: Category[] }>({ queryKey: ['/api/admin/kategori'] })
  const categories = categoryData?.categories ?? []
  const categoryFacet: Facet = { id: 'category', title: 'Kategori', options: categories.map(({ id, name, private: isPrivate }) => ({ value: String(id), label: isPrivate ? `${name} (privat)` : name })) }
  const [managing, setManaging] = useState(false)
  const [creating, setCreating] = useState<null | { copyFrom?: CampaignRow }>(null)

  async function duplicate(campaign: CampaignRow) {
    try {
      const { campaign: created } = await request<{ campaign: CampaignRow }>('/api/admin/kampanye', 'POST', {
        title: `${campaign.title} (salinan)`, categoryId: campaign.categoryId, currency: campaign.currency, copyFrom: campaign.id,
      })
      toast.success(`Kampanye ${created.title} dibuat.`)
      navigate(`/admin/kampanye/${created.id}`)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menduplikasi.') }
  }

  const columns: Column<CampaignRow>[] = [
    {
      id: 'title', header: 'Kampanye', sortable: true, cell: campaign => <div className="min-w-0 leading-tight">
        <Link className="break-words font-medium underline-offset-4 hover:underline" to={`/admin/kampanye/${campaign.id}`}>{campaign.title}</Link>
        <p className="text-xs text-muted-foreground">
          {campaign.category}{campaign.categoryPrivate && ' · privat'} · /k/{campaign.slug}
        </p>
      </div>,
    },
    {
      id: 'status', header: 'Status', sortable: true, cell: campaign => <span className="flex flex-wrap items-center gap-1.5">
        <Badge variant={CAMPAIGN_STATUS[campaign.status].variant}>{CAMPAIGN_STATUS[campaign.status].label}</Badge>
        {campaign.status === 'published' && !campaign.listed && <Badge variant="outline">Tidak di daftar</Badge>}
      </span>,
    },
    {
      id: 'target', header: 'Target', cell: campaign => campaign.target
        ? <span className="tabular-nums">{displayAmount(BigInt(campaign.target), campaign.currency)}</span>
        : <span className="text-muted-foreground">tanpa target</span>,
    },
    { id: 'deadline', header: 'Berakhir', sortable: true, cell: campaign => <span className="text-muted-foreground">{showDeadline(campaign.deadline) ?? '—'}</span> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Kampanye</h1>
        <p className="text-sm text-muted-foreground">Semua kampanye organisasi. Kampanye dibuat dan diterbitkan oleh tim internal.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setManaging(true)}><Tags />Kelola kategori</Button>
        <Button onClick={() => setCreating({})}><Plus />Buat kampanye</Button>
      </div>
    </div>
    <DataTable table={table} columns={columns} facets={[STATUS_FACET, categoryFacet]} rowKey={campaign => campaign.id}
      searchPlaceholder="Cari kampanye…" empty="Belum ada kampanye."
      actions={campaign => <div className="flex justify-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${campaign.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><Link to={`/admin/kampanye/${campaign.id}`}>Buka kampanye</Link></DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void duplicate(campaign)}><Copy />Duplikat</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>} />
    {managing && <CategoryManager categories={categories} onClose={() => setManaging(false)} />}
    {creating && <CreateCampaignDialog categories={categories} copyFrom={creating.copyFrom} onClose={() => setCreating(null)} />}
  </div>
}
