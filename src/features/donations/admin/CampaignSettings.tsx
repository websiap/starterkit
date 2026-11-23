/** @jsxImportSource react */
// The campaign's workspace (phase 2), laid out like the prototype: a header over a two-column grid whose left
// column is the grouped section navigation (a select on mobile), and whose right column shows the section named
// by the URL (Ringkasan: Laporan, Donasi / Halaman & formulir: Cerita & kabar, Formulir donasi / Kampanye:
// Pengaturan).
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, ChevronLeft, Eye, FilePenLine, HandCoins, Settings, Share2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { CAMPAIGN_STATUS, campaignPath, showDeadline, type CampaignDetail, type CampaignStatus, type Category } from '@/features/donations/contract'
import { FORM_TYPE_META } from '@/features/donations/form-meta'
import { displayAmount, parseAmount } from '@/features/donations/money'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { CategorySelect } from './CreateCampaign'
import { StoryUpdates } from './StoryUpdates'
import { FormEditor } from './FormEditor'
import Report from '@/features/donations/app/Report'
import { DonationQueue } from '@/features/donations/app/Donasi'

/** The workspace's sections, grouped as the prototype's navigation is. Only built sections are listed. */
const GROUPS: { label: string; items: { id: string; label: string; icon: typeof Settings }[] }[] = [
  { label: 'Ringkasan', items: [{ id: 'laporan', label: 'Laporan', icon: CalendarClock }, { id: 'donasi', label: 'Donasi', icon: HandCoins }] },
  { label: 'Halaman & formulir', items: [{ id: 'konten', label: 'Cerita & kabar', icon: FilePenLine }, { id: 'formulir', label: 'Formulir donasi', icon: Wallet }] },
  { label: 'Kampanye', items: [{ id: 'pengaturan', label: 'Pengaturan', icon: Settings }] },
]

const SECTION_IDS = GROUPS.flatMap(group => group.items.map(item => item.id))
/** The section the URL names; without one, a campaign that runs opens on its report and one still being prepared
 *  (draft, review) on its settings, where its next step is. */
const sectionOf = (value: string | undefined, status: CampaignStatus | undefined) =>
  SECTION_IDS.includes(value ?? '') ? value! : status === 'draft' || status === 'review' ? 'pengaturan' : 'laporan'

/** A section's title and note above its body, as the other sections draw theirs. */
function SectionHead({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return <div className="space-y-4">
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
    {children}
  </div>
}

/** The lifecycle action that takes a campaign from its current status to the one a radio chose, if any. */
const TRANSITIONS: Record<CampaignStatus, Partial<Record<CampaignStatus, string>>> = {
  draft: { review: 'submit', published: 'publish' },
  review: { draft: 'return', published: 'publish' },
  published: {},
  archived: { draft: 'reopen' },
}

export default function CampaignSettings() {
  const params = useParams()
  const id = Number(params.id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const valid = Number.isSafeInteger(id) && id > 0
  const { data, error, isLoading, refetch } = useQuery<{ campaign: CampaignDetail }>({ queryKey: [`/api/admin/kampanye/${id}`], enabled: valid })
  const section = sectionOf(params.section, data?.campaign.status)
  const { data: categoryData } = useQuery<{ categories: Category[] }>({ queryKey: ['/api/admin/kategori'] })
  const campaign = data?.campaign
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<'archive' | 'delete' | null>(null)

  if (!valid) return <p className="text-muted-foreground">Kampanye tidak ditemukan.</p>
  if (isLoading) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-64" /></div>
  if (error || !campaign) return <div className="space-y-4">
    <p className="text-muted-foreground">{error instanceof Error ? error.message : 'Kampanye tidak ditemukan.'}</p>
    <Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
  </div>

  function open(next: string) {
    navigate(`/admin/kampanye/${id}/${next}`, { replace: false })
  }

  async function act(action: string, done: string) {
    setBusy(true)
    try {
      const { campaign: next } = await request<{ campaign: CampaignDetail }>(`/api/admin/kampanye/${id}`, 'POST', { action })
      client.setQueryData([`/api/admin/kampanye/${id}`], { campaign: next })
      toast.success(done)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal.') }
    setBusy(false)
  }

  async function remove() {
    setBusy(true)
    try {
      await request(`/api/admin/kampanye/${id}`, 'DELETE')
      toast.success('Kampanye dihapus.')
      navigate('/admin/kampanye')
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menghapus.'); setBusy(false) }
  }

  const public_ = campaign.status === 'published' || campaign.status === 'archived'

  return <div className="space-y-6">
    <div className="space-y-3">
      <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground"><Link to="/admin/kampanye"><ChevronLeft />Semua kampanye</Link></Button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{campaign.title}</h1>
          <Badge variant={CAMPAIGN_STATUS[campaign.status].variant}>{CAMPAIGN_STATUS[campaign.status].label}</Badge>
          {campaign.status === 'published' && <Badge variant="outline">{campaign.listed && !campaign.categoryPrivate ? 'Tampil di daftar' : 'Tidak di daftar'}</Badge>}
        </div>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <CalendarClock className="size-4" />
          {campaign.deadline && <>Berakhir {showDeadline(campaign.deadline)} · </>}
          {campaign.target ? `Target ${displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}` : 'Tanpa target'}
          {campaign.formType && <> · Formulir {FORM_TYPE_META[campaign.formType].label}</>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {public_ && <Button variant="outline" asChild><a href={campaignPath(campaign.slug)} target="_blank" rel="noopener noreferrer"><Eye />Lihat halaman</a></Button>}
        <Button variant="outline" disabled={busy} onClick={() => {
          void navigator.clipboard.writeText(`${window.location.origin}${campaignPath(campaign.slug)}`)
          toast.success('Tautan kampanye disalin.')
        }}><Share2 />Bagikan</Button>
        {campaign.status === 'published' && <Button variant="outline" disabled={busy} onClick={() => setConfirming('archive')}>Arsipkan</Button>}
        {campaign.status === 'draft' && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label="Aksi lain"><Settings /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => setConfirming('delete')}>Hapus kampanye…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="lg:hidden">
        <Select value={section} onValueChange={open}>
          <SelectTrigger className="w-full" aria-label="Bagian kampanye"><SelectValue /></SelectTrigger>
          <SelectContent>
            {GROUPS.map(group => <SelectGroup key={group.label}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.items.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}
            </SelectGroup>)}
          </SelectContent>
        </Select>
      </div>
      <nav aria-label="Bagian kampanye" className="hidden space-y-5 lg:block">
        {GROUPS.map(group => <div key={group.label} className="space-y-1">
          <p className="px-2 text-xs font-medium text-muted-foreground">{group.label}</p>
          {group.items.map(item => <button key={item.id} type="button" data-on={section === item.id}
            onClick={() => open(item.id)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent data-[on=true]:bg-accent data-[on=true]:font-medium data-[on=true]:text-accent-foreground">
            <item.icon className="size-4" />{item.label}
          </button>)}
        </div>)}
      </nav>

      <div className="min-w-0">
        {section === 'laporan' && <SectionHead title="Laporan" note="Ringkasan donasi kampanye ini. Laporan semua kampanye ada di Operasional → Laporan."><Report campaignId={campaign.id} /></SectionHead>}
        {section === 'donasi' && <SectionHead title="Donasi" note="Donasi kampanye ini. Tandai lunas setelah transfernya dicocokkan."><DonationQueue campaignId={campaign.id} /></SectionHead>}
        {section === 'konten' && <StoryUpdates campaign={campaign} />}
        {section === 'formulir' && <FormEditor campaign={campaign} />}
        {section === 'pengaturan' && <Pengaturan campaign={campaign} categories={categoryData?.categories ?? []} busy={busy} onAct={act} />}
      </div>
    </div>

    {confirming === 'archive' && <ConfirmDialog open onOpenChange={() => setConfirming(null)} title="Arsipkan kampanye?"
      description="Halaman tidak lagi menerima donasi baru. Pembayaran yang sedang berjalan tetap dicatat."
      confirmLabel="Arsipkan" onConfirm={() => { setConfirming(null); void act('archive', 'Kampanye diarsipkan.') }} />}
    {confirming === 'delete' && <ConfirmDialog open onOpenChange={() => setConfirming(null)} destructive title="Hapus kampanye ini?"
      description="Hanya draf yang bisa dihapus. Tindakan ini tidak bisa dibatalkan." confirmLabel="Hapus"
      onConfirm={() => { setConfirming(null); void remove() }} />}
  </div>
}

/** The "Pengaturan" section, the prototype's cards: Dasar, Target & waktu, Status & visibilitas. */
function Pengaturan({ campaign, categories, busy, onAct }: {
  campaign: CampaignDetail; categories: Category[]; busy: boolean
  onAct: (action: string, done: string) => Promise<void>
}) {
  const client = useQueryClient()
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' })
  const [unlimited, setUnlimited] = useState(campaign.target === null)
  const [noEnd, setNoEnd] = useState(campaign.deadline === null)
  const [listed, setListed] = useState(campaign.listed)
  const [featured, setFeatured] = useState(campaign.featured)
  const [status, setStatus] = useState<CampaignStatus>(campaign.status)
  const [codeMode, setCodeMode] = useState(campaign.uniqueCode.mode)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setState({ busy: true, error: '' })
    try {
      if (status !== campaign.status) {
        const action = TRANSITIONS[campaign.status]?.[status]
        if (!action) { setState({ busy: false, error: 'Perubahan status itu tidak tersedia dari status sekarang.' }); return }
        await onAct(action, CAMPAIGN_STATUS[status].label === 'Terbit' ? 'Kampanye terbit.' : status === 'review' ? 'Kampanye menunggu tinjauan.' : 'Kampanye kembali ke draf.')
      }
      const { campaign: next } = await request<{ campaign: CampaignDetail }>(`/api/admin/kampanye/${campaign.id}`, 'PUT', {
        slug: String(data.get('slug') ?? ''),
        title: data.get('title'),
        categoryId: Number(data.get('categoryId')),
        currency: data.get('currency'),
        target: unlimited ? null : data.get('target'),
        deadline: noEnd ? null : (data.get('deadline') || null),
        location: data.get('location'),
        locationUrl: data.get('locationUrl'),
        listed,
        featured,
        uniqueCode: {
          mode: codeMode,
          fixed: codeMode === 'fixed' ? Number(data.get('uniqueCodeFixed')) : null,
          min: codeMode === 'random' ? (data.get('uniqueCodeMin') ? Number(data.get('uniqueCodeMin')) : null) : null,
          max: codeMode === 'random' ? (data.get('uniqueCodeMax') ? Number(data.get('uniqueCodeMax')) : null) : null,
        },
      })
      client.setQueryData([`/api/admin/kampanye/${campaign.id}`], { campaign: next })
      setState({ busy: false, error: '' })
      toast.success('Pengaturan kampanye disimpan.')
    } catch (failure) { setState({ busy: false, error: failure instanceof Error ? failure.message : 'Gagal menyimpan.' }) }
  }

  const reachable = (target: CampaignDetail['status']) => target === campaign.status || Boolean(TRANSITIONS[campaign.status]?.[target])

  return <form onSubmit={submit} className="space-y-6">
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">Pengaturan kampanye</h2>
      <p className="text-sm text-muted-foreground">Perubahan berlaku untuk donasi baru. Donasi yang sudah ada tetap memakai nilai saat dibuat.</p>
    </div>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Dasar</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="campaign-title">Judul</Label>
            <Input id="campaign-title" name="title" defaultValue={campaign.title} required maxLength={160} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-slug">Alamat halaman</Label>
            <div className="flex min-w-0 items-center rounded-md border border-input shadow-xs focus-within:ring-[3px] focus-within:ring-ring/50">
              <span className="shrink-0 border-r bg-muted px-3 py-1.5 text-sm text-muted-foreground">/k/</span>
              <Input id="campaign-slug" name="slug" className="h-9 rounded-none border-0 shadow-none focus-visible:ring-0" defaultValue={campaign.slug} required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" />
            </div>
            <p className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung. Alamat lama tetap mengarah ke kampanye ini.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-category">Kategori</Label>
            <CategorySelect categories={categories} name="categoryId" id="campaign-category" defaultValue={campaign.categoryId} />
            <p className="text-xs text-muted-foreground">Kategori diatur di daftar Kampanye → Kelola kategori.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-location">Lokasi</Label>
            <Input id="campaign-location" name="location" defaultValue={campaign.location} maxLength={160} placeholder="cth: Padang, Sumatera Barat" />
            <Input name="locationUrl" defaultValue={campaign.locationUrl} maxLength={500} type="url" placeholder="Tautan Google Maps (opsional)" aria-label="Tautan Google Maps" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Target &amp; waktu</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="campaign-currency">Mata uang</Label>
            <Select name="currency" defaultValue={campaign.currency}>
              <SelectTrigger id="campaign-currency" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="IDR">IDR (Rupiah)</SelectItem>
                <SelectItem value="MYR">MYR (Ringgit)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-target">Target donasi</Label>
            {unlimited ? <Input id="campaign-target" value="Tanpa target" disabled readOnly /> :
              <Input id="campaign-target" name="target" defaultValue={campaign.target ?? ''} required inputMode="decimal"
                placeholder={campaign.currency === 'MYR' ? 'cth: 50000.00' : 'cth: 50000000'} />}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={unlimited} onCheckedChange={value => setUnlimited(value === true)} />Tanpa target
            </label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-deadline">Batas waktu</Label>
            {noEnd ? <Input id="campaign-deadline" value="Tanpa batas waktu" disabled readOnly /> :
              <Input id="campaign-deadline" name="deadline" type="date" defaultValue={campaign.deadline ?? ''} />}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={noEnd} onCheckedChange={value => setNoEnd(value === true)} />Tanpa batas waktu
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Kode unik transfer</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="campaign-code-mode">Cara menambahkan kode unik ke jumlah transfer</Label>
            <Select name="uniqueCodeMode" value={codeMode} onValueChange={value => setCodeMode(value as typeof codeMode)}>
              <SelectTrigger id="campaign-code-mode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="off">Tanpa kode unik</SelectItem>
                <SelectItem value="fixed">Kode tetap</SelectItem>
                <SelectItem value="random">Kode acak unik per rekening &amp; jumlah</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Kode unik memudahkan CS mencocokan transfer dengan donasi. Donasi yang sudah ada tetap memakai kode saat dibuat.</p>
          </div>
          {codeMode === 'fixed' && <div className="space-y-2">
            <Label htmlFor="campaign-code-fixed">Kode tetap (1–999)</Label>
            <Input id="campaign-code-fixed" name="uniqueCodeFixed" type="number" min={1} max={999} defaultValue={campaign.uniqueCode.fixed ?? ''} required />
          </div>}
          {codeMode === 'random' && <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="campaign-code-min">Kode terkecil</Label>
              <Input id="campaign-code-min" name="uniqueCodeMin" type="number" min={1} max={999} defaultValue={campaign.uniqueCode.min ?? 1} placeholder="1" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="campaign-code-max">Kode terbesar</Label>
              <Input id="campaign-code-max" name="uniqueCodeMax" type="number" min={1} max={999} defaultValue={campaign.uniqueCode.max ?? 999} placeholder="999" />
            </div>
          </div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Status &amp; visibilitas</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Status</legend>
            {(['draft', 'review', 'published'] as const).map(value => <label key={value} className="flex items-start gap-2 text-sm">
              <input type="radio" name="campaign-status" value={value} checked={status === value}
                disabled={busy || state.busy || !reachable(value)} onChange={() => setStatus(value)}
                className="mt-0.5 size-4 accent-primary" />
              <span>{CAMPAIGN_STATUS[value].label}
                <span className="block text-xs text-muted-foreground">{
                  value === 'draft' ? 'Hanya tim yang bisa melihat pratinjau.'
                  : value === 'review' ? 'Administrator yang menerbitkan.'
                  : 'Halaman menerima donasi.'}</span>
              </span>
            </label>)}
            <p className="text-xs text-muted-foreground">Untuk mengarsipkan, pakai tombol Arsipkan di atas.</p>
          </fieldset>
          <div className="border-t pt-4">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={listed} onCheckedChange={value => setListed(value === true)} />
              <span>Tampil di daftar kampanye publik
                <span className="block text-xs text-muted-foreground">Kalau mati, kampanye hanya bisa dibuka lewat tautan langsung. Kategori privat selalu tersembunyi dari daftar.</span>
              </span>
            </label>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={featured} onCheckedChange={value => setFeatured(value === true)} />
              <span>Jadikan kampanye pilihan
                <span className="block text-xs text-muted-foreground">Tampil di deretan "Pilihan" di atas daftar kampanye publik, selama kampanye ini juga tampil di daftar.</span>
              </span>
            </label>
          </div>
        </CardContent>
      </Card>
    </div>
    {state.error && <Alert variant="destructive" role="alert"><AlertDescription>{state.error}</AlertDescription></Alert>}
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" disabled={state.busy} onClick={() => {
        setUnlimited(campaign.target === null); setNoEnd(campaign.deadline === null)
        setListed(campaign.listed); setFeatured(campaign.featured); setStatus(campaign.status); setCodeMode(campaign.uniqueCode.mode); setState({ busy: false, error: '' })
      }}>Batal</Button>
      <Button type="submit" disabled={state.busy || busy}>{state.busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </div>
  </form>
}
