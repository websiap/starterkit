/** @jsxImportSource react */
// "Embed & daftar" (INVENTORY 13.1–13.2, PLAN phase 8 items 1–2): the stored listing definitions and the snippets a
// page pastes to show them. Each definition fixes its layout (grid/list/slider/expandable), where its campaigns come
// from (a category, or the team's own order), the initial and load-more limits, the columns and whether the CTA shows.
// Cloning, editing and deleting are here; the whole definition is validated again by the server.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Code, Copy, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LISTING_SOURCES, LISTING_STYLES, type CampaignRow, type Category, type Listing, type ListingInput } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { FragmentSnippet, Snippet } from './Snippet'

type CampaignPage = { items?: CampaignRow[]; rows?: CampaignRow[] }

const empty: ListingInput = {
  name: '', style: 'grid', source: 'category', categoryId: null, campaignIds: [], initialLimit: 6, loadMore: true,
  columns: 3, mobileColumns: 1, cta: true,
}

const styleLabel = (value: Listing['style']) => LISTING_STYLES.find(style => style.value === value)?.label ?? value

export default function Embed() {
  const client = useQueryClient()
  const { data } = useQuery<{ listings: Listing[] }>({ queryKey: ['/api/admin/daftar'] })
  const { data: categoryData } = useQuery<{ categories: Category[] }>({ queryKey: ['/api/admin/kategori'] })
  const { data: campaignData } = useQuery<CampaignPage>({ queryKey: ['/api/admin/kampanye'] })
  const listings = data?.listings ?? []
  const categories = categoryData?.categories ?? []
  const campaigns = campaignData?.items ?? campaignData?.rows ?? []
  const [draft, setDraft] = useState<{ id: number | null; value: ListingInput } | null>(null)
  const [deleting, setDeleting] = useState<Listing | null>(null)
  const [sharing, setSharing] = useState<Listing | null>(null)
  const [fragments, setFragments] = useState(false)
  const [busy, setBusy] = useState(false)

  const editOf = (listing: Listing): ListingInput => ({
    name: listing.name, style: listing.style, source: listing.source, categoryId: listing.categoryId,
    campaignIds: listing.campaigns.map(campaign => campaign.id), initialLimit: listing.initialLimit,
    loadMore: listing.loadMore, columns: listing.columns, mobileColumns: listing.mobileColumns, cta: listing.cta,
  })

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      const next = draft.id === null
        ? await request<{ listings: Listing[] }>('/api/admin/daftar', 'POST', { listing: draft.value })
        : await request<{ listings: Listing[] }>(`/api/admin/daftar/${draft.id}`, 'PUT', draft.value)
      client.setQueryData(['/api/admin/daftar'], { listings: next.listings })
      toast.success('Daftar disimpan.')
      setDraft(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  async function duplicate(listing: Listing) {
    try {
      const next = await request<{ listings: Listing[] }>('/api/admin/daftar', 'POST', { copyFrom: listing.id })
      client.setQueryData(['/api/admin/daftar'], { listings: next.listings })
      toast.success('Daftar diduplikasi.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menduplikasi.')
    }
  }

  async function remove() {
    if (!deleting) return
    setBusy(true)
    try {
      const next = await request<{ listings: Listing[] }>(`/api/admin/daftar/${deleting.id}`, 'DELETE')
      client.setQueryData(['/api/admin/daftar'], { listings: next.listings })
      toast.success('Daftar dihapus. Snippet lamanya berhenti menampilkan apa pun.')
      setDeleting(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menghapus.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Embed &amp; daftar</h1>
        <p className="text-sm text-muted-foreground">Daftar kampanye yang bisa dipasang di halaman lain sebagai iframe. Gaya, sumber kampanye, dan batasnya tersimpan di sini.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setFragments(true)}><Code />Snippet potongan</Button>
        <Button onClick={() => setDraft({ id: null, value: { ...empty } })}><Plus />Buat daftar</Button>
      </div>
    </div>

    {listings.length === 0
      ? <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">Belum ada daftar. Buat satu untuk mendapatkan snippet iframe.</div>
      : <div className="overflow-hidden rounded-xl border bg-background">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">Nama</th>
              <th className="hidden px-4 py-2 font-medium sm:table-cell">Gaya</th>
              <th className="hidden px-4 py-2 font-medium lg:table-cell">Sumber</th>
              <th className="px-4 py-2 font-medium text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {listings.map(listing => <tr className="border-t" key={listing.id}>
              <td className="px-4 py-3">
                <p className="font-medium">{listing.name}</p>
                <p className="text-xs text-muted-foreground">{listing.initialLimit} kartu awal · {listing.loadMore ? 'muat lebih banyak' : 'tanpa muat lebih banyak'} · {listing.columns}/{listing.mobileColumns} kolom</p>
              </td>
              <td className="hidden px-4 py-3 sm:table-cell"><Badge variant="outline">{styleLabel(listing.style)}</Badge></td>
              <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">
                {listing.source === 'category' ? `Kategori ${listing.categoryName}` : `${listing.campaigns.length} kampanye (urutan manual)`}
              </td>
              <td className="px-4 py-3">
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="icon" aria-label={`Snippet ${listing.name}`} onClick={() => setSharing(listing)}><Copy /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Pratinjau ${listing.name}`} asChild>
                    <a href={`/embed/daftar/${listing.key}`} target="_blank" rel="noreferrer"><ExternalLink /></a>
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Ubah ${listing.name}`} onClick={() => setDraft({ id: listing.id, value: editOf(listing) })}><Pencil /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Duplikasi ${listing.name}`} onClick={() => void duplicate(listing)}><Copy className="opacity-60" /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Hapus ${listing.name}`} onClick={() => setDeleting(listing)}><Trash2 /></Button>
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}

    {draft && <ListingSheet draft={draft} categories={categories} campaigns={campaigns} busy={busy}
      onChange={value => setDraft({ ...draft, value })} onClose={() => setDraft(null)} onSubmit={() => void save()} />}
    {sharing && <Snippet listing={sharing} onClose={() => setSharing(null)} />}
    {fragments && <FragmentSnippet campaigns={campaigns} onClose={() => setFragments(false)} />}
    <ConfirmDialog open={deleting !== null} onOpenChange={open => !open && setDeleting(null)} title="Hapus daftar?"
      description="Snippet yang sudah dipasang di halaman lain akan berhenti menampilkan kampanye. Kampanyenya sendiri tidak terhapus."
      confirmLabel="Hapus" destructive onConfirm={() => void remove()} />
  </div>
}

/** The definition editor. A manual listing keeps its own order: campaigns are added and moved here, never by drag. */
function ListingSheet({ draft, categories, campaigns, busy, onChange, onClose, onSubmit }: {
  draft: { id: number | null; value: ListingInput }
  categories: Category[]
  campaigns: CampaignRow[]
  busy: boolean
  onChange: (value: ListingInput) => void
  onClose: () => void
  onSubmit: () => void
}) {
  const { value } = draft
  const set = <K extends keyof ListingInput>(key: K, next: ListingInput[K]) => onChange({ ...value, [key]: next })
  const chosen = value.campaignIds.map(id => campaigns.find(campaign => campaign.id === id)).filter(Boolean) as CampaignRow[]
  const available = campaigns.filter(campaign => !value.campaignIds.includes(campaign.id))
  const move = (index: number, by: number) => {
    const ids = [...value.campaignIds]
    const target = index + by
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target]!, ids[index]!]
    set('campaignIds', ids)
  }
  const firstCategory = categories[0]?.id ?? null

  return <FormSheet open onOpenChange={open => !open && onClose()} title={draft.id === null ? 'Buat daftar' : 'Ubah daftar'}
    description="Daftar ini hanya menampilkan kampanye yang terbit, ada di daftar, dan kategorinya publik." busy={busy}
    dirty onSubmit={onSubmit} submitLabel="Simpan">
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="listing-name">Nama</Label>
        <Input id="listing-name" value={value.name} maxLength={80} onChange={event => set('name', event.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Gaya</Label>
          <Select value={value.style} onValueChange={next => set('style', next as ListingInput['style'])}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LISTING_STYLES.map(style => <SelectItem value={style.value} key={style.value}>{style.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Sumber kampanye</Label>
          <Select value={value.source} onValueChange={next => set('source', next as ListingInput['source'])}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LISTING_SOURCES.map(source => <SelectItem value={source.value} key={source.value}>{source.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      {value.source === 'category'
        ? <div className="space-y-2">
          <Label>Kategori</Label>
          <Select value={String(value.categoryId ?? firstCategory ?? '')} onValueChange={next => set('categoryId', Number(next))}>
            <SelectTrigger><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
            <SelectContent>{categories.map(category => <SelectItem value={String(category.id)} key={category.id}>{category.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        : <div className="space-y-2">
          <Label>Kampanye &amp; urutan</Label>
          {chosen.length === 0 && <p className="text-xs text-muted-foreground">Belum ada kampanye dipilih.</p>}
          <ol className="space-y-1">
            {chosen.map((campaign, index) => <li className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm" key={campaign.id}>
              <span className="flex-1 truncate">{campaign.title}</span>
              <button type="button" className="text-xs text-muted-foreground disabled:opacity-40" disabled={index === 0}
                onClick={() => move(index, -1)} aria-label={`Naikkan ${campaign.title}`}>↑</button>
              <button type="button" className="text-xs text-muted-foreground disabled:opacity-40" disabled={index === chosen.length - 1}
                onClick={() => move(index, 1)} aria-label={`Turunkan ${campaign.title}`}>↓</button>
              <button type="button" className="text-xs text-muted-foreground" aria-label={`Keluarkan ${campaign.title}`}
                onClick={() => set('campaignIds', value.campaignIds.filter(id => id !== campaign.id))}>×</button>
            </li>)}
          </ol>
          {available.length > 0 && <Select value="" onValueChange={next => set('campaignIds', [...value.campaignIds, Number(next)])}>
            <SelectTrigger><SelectValue placeholder="Tambah kampanye…" /></SelectTrigger>
            <SelectContent>{available.map(campaign => <SelectItem value={String(campaign.id)} key={campaign.id}>{campaign.title}</SelectItem>)}</SelectContent>
          </Select>}
        </div>}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="listing-limit">Kartu awal</Label>
          <Input id="listing-limit" type="number" min={1} max={48} value={value.initialLimit}
            onChange={event => set('initialLimit', Math.min(48, Math.max(1, Number(event.target.value) || 1)))} />
        </div>
        <div className="space-y-2">
          <Label>Kolom desktop</Label>
          <Select value={String(value.columns)} onValueChange={next => set('columns', Number(next))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{[1, 2, 3, 4].map(n => <SelectItem value={String(n)} key={n}>{n}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Kolom ponsel</Label>
          <Select value={String(value.mobileColumns)} onValueChange={next => set('mobileColumns', Number(next))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{[1, 2].map(n => <SelectItem value={String(n)} key={n}>{n}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={value.loadMore} onCheckedChange={next => set('loadMore', next === true)} />Tampilkan tombol “Muat lebih banyak”</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={value.cta} onCheckedChange={next => set('cta', next === true)} />Tampilkan tombol donasi pada gaya “Bisa diperluas”</label>
    </div>
  </FormSheet>
}
