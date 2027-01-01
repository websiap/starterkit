/** @jsxImportSource react */
// The administrator's campaign list (INVENTORY 2.1): every campaign of the organization, with its lifecycle and
// visibility, the categories it sits in ("Kelola kategori"), and the way in: create (with an optional source to
// copy from, as in the prototype), open the workspace.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus, Tags } from 'lucide-react'
import { CAMPAIGN_STATUS, showDeadline, type CampaignRow, type Category } from '@/features/donations/contract'
import { displayAmount, displayDecimal, parseAmount } from '@/features/donations/money'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { CategoryManager } from './CategoryManager'
import { CreateCampaignDialog } from './CreateCampaign'

const STATUS_FACET: Facet = {
  id: 'status',
  title: 'Status',
  options: Object.entries(CAMPAIGN_STATUS).map(([value, { label }]) => ({ value, label })),
}

const percentFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

/** Real collected percentage of the target (unclamped, so >100% stays accurate in text); null without a target. */
function collectedPercent(campaign: CampaignRow): number | null {
  if (!campaign.target) return null
  const target = parseAmount(campaign.target, campaign.currency)
  if (!target || target <= 0n) return null
  const collected = parseAmount(campaign.collected, campaign.currency) ?? 0n
  return Math.round(Number((collected * 1000n) / target)) / 10
}

function CollectedCell({ campaign }: { campaign: CampaignRow }) {
  const amount = displayDecimal(campaign.collected, campaign.currency)
  const percent = collectedPercent(campaign)
  if (percent === null) return <span className="whitespace-nowrap tabular-nums">{amount}</span>
  const width = Math.min(100, Math.max(0, percent))
  return <div className="min-w-0 space-y-1">
    <div className="flex items-baseline justify-between gap-2 tabular-nums">
      <span className="whitespace-nowrap font-medium">{amount}</span>
      <span className="whitespace-nowrap text-xs text-muted-foreground">{percentFormat.format(percent)}%</span>
    </div>
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar"
      aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}
      aria-label={`Terkumpul ${percentFormat.format(percent)}%`}>
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${width}%` }} />
    </div>
  </div>
}

function CampaignCard({ campaign }: { campaign: CampaignRow }) {
  return <Link to={`/admin/kampanye/${campaign.id}`} className="block space-y-2.5 p-4 transition-colors active:bg-muted/50">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-0.5 leading-tight">
        <p className="break-words font-medium text-foreground">{campaign.title}</p>
        <p className="break-words text-xs text-muted-foreground">
          {campaign.category}{campaign.categoryPrivate && ' · privat'}
        </p>
      </div>
      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={CAMPAIGN_STATUS[campaign.status].variant}>{CAMPAIGN_STATUS[campaign.status].label}</Badge>
      {campaign.status === 'published' && (!campaign.listed || campaign.categoryPrivate) && <Badge variant="outline">Tidak di daftar</Badge>}
    </div>
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <div className="col-span-2 min-w-0">
        <dt className="mb-0.5 text-xs text-muted-foreground">Terkumpul</dt>
        <dd className="min-w-0"><CollectedCell campaign={campaign} /></dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">Target</dt>
        <dd className="break-words tabular-nums">
          {campaign.target
            ? displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)
            : <span className="text-muted-foreground">tanpa target</span>}
        </dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">Berakhir</dt>
        <dd className="break-words text-muted-foreground">{showDeadline(campaign.deadline) ?? '—'}</dd>
      </div>
    </dl>
  </Link>
}

export default function Kampanye() {
  const table = useDataTable<CampaignRow>({ endpoint: '/api/admin/kampanye', facets: ['status', 'category'], defaultSort: '-updated_at' })
  const { data: categoryData } = useQuery<{ categories: Category[] }>({ queryKey: ['/api/admin/kategori'] })
  const categories = categoryData?.categories ?? []
  const categoryFacet: Facet = { id: 'category', title: 'Kategori', options: categories.map(({ id, name, private: isPrivate }) => ({ value: String(id), label: isPrivate ? `${name} (privat)` : name })) }
  const [managing, setManaging] = useState(false)
  const [creating, setCreating] = useState(false)

  const columns: Column<CampaignRow>[] = [
    {
      id: 'title', header: 'Kampanye', sortable: true, className: 'max-w-[260px] whitespace-normal', cell: campaign => <div className="min-w-0 leading-tight">
        <Link className="break-words font-medium underline-offset-4 hover:underline" to={`/admin/kampanye/${campaign.id}`}>{campaign.title}</Link>
        <p className="text-xs text-muted-foreground">
          {campaign.category}{campaign.categoryPrivate && ' · privat'}
        </p>
      </div>,
    },
    {
      id: 'status', header: 'Status', sortable: true, className: 'w-28 whitespace-normal', cell: campaign => <span className="flex flex-wrap items-center gap-1.5">
        <Badge variant={CAMPAIGN_STATUS[campaign.status].variant}>{CAMPAIGN_STATUS[campaign.status].label}</Badge>
        {/* The prototype marks a published campaign "Tidak di daftar" when it is unlisted or its category is private. */}
        {campaign.status === 'published' && (!campaign.listed || campaign.categoryPrivate) && <Badge variant="outline">Tidak di daftar</Badge>}
      </span>,
    },
    {
      id: 'collected', header: 'Terkumpul', className: 'hidden md:table-cell w-44', cell: campaign => <CollectedCell campaign={campaign} />,
    },
    {
      id: 'target', header: 'Target', className: 'hidden lg:table-cell whitespace-nowrap', cell: campaign => campaign.target
        ? <span className="tabular-nums">{displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}</span>
        : <span className="text-muted-foreground">tanpa target</span>,
    },
    { id: 'deadline', header: 'Berakhir', sortable: true, className: 'hidden lg:table-cell whitespace-nowrap', cell: campaign => <span className="text-muted-foreground">{showDeadline(campaign.deadline) ?? '—'}</span> },
    // The prototype's last column: the row's way into the workspace.
    { id: 'open', header: '', cardHidden: true, className: 'w-8', cell: campaign => <Link className="flex justify-end text-muted-foreground" aria-label={`Buka ${campaign.title}`} to={`/admin/kampanye/${campaign.id}`}><ChevronRight className="size-4" /></Link> },
  ]

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Kampanye</h1>
        <p className="text-sm text-muted-foreground">Semua kampanye organisasi. Kampanye dibuat dan diterbitkan oleh tim internal.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setManaging(true)}><Tags />Kelola kategori</Button>
        <Button onClick={() => setCreating(true)}><Plus />Buat kampanye</Button>
      </div>
    </div>
    <DataTable table={table} columns={columns} facets={[STATUS_FACET, categoryFacet]} rowKey={campaign => campaign.id}
      mobileCards={campaign => <CampaignCard campaign={campaign} />}
      searchPlaceholder="Cari kampanye…" empty="Belum ada kampanye." />
    {managing && <CategoryManager categories={categories} onClose={() => setManaging(false)} />}
    {creating && <CreateCampaignDialog categories={categories} onClose={() => setCreating(false)} />}
  </div>
}
