/** @jsxImportSource react */
// The campaign's workspace, starting with its basics (phase 2 slice 1): identity and address, target and deadline,
// location, visibility, and the lifecycle actions. Story, form, payment and CS sections arrive with the next slices.
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Copy, MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { CAMPAIGN_STATUS, campaignPath, type CampaignDetail, type Category } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { CategorySelect } from './CreateCampaign'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** What each lifecycle action offers, by the status it needs. */
const ACTIONS: Record<string, { action: string; label: string; done: string }[]> = {
  draft: [
    { action: 'submit', label: 'Ajukan tinjauan', done: 'Kampanye menunggu tinjauan.' },
    { action: 'publish', label: 'Terbitkan', done: 'Kampanye terbit.' },
  ],
  review: [
    { action: 'publish', label: 'Terbitkan', done: 'Kampanye terbit.' },
    { action: 'return', label: 'Kembalikan ke draf', done: 'Kampanye kembali ke draf.' },
  ],
  published: [{ action: 'archive', label: 'Arsipkan', done: 'Kampanye diarsipkan.' }],
  archived: [{ action: 'reopen', label: 'Buka lagi sebagai draf', done: 'Kampanye kembali ke draf.' }],
}

export default function CampaignSettings() {
  const params = useParams()
  const id = Number(params.id)
  const navigate = useNavigate()
  const client = useQueryClient()
  const valid = Number.isSafeInteger(id) && id > 0
  const { data, error, isLoading, refetch } = useQuery<{ campaign: CampaignDetail }>({ queryKey: [`/api/admin/kampanye/${id}`], enabled: valid })
  const { data: categoryData } = useQuery<{ categories: Category[] }>({ queryKey: ['/api/admin/kategori'] })
  const campaign = data?.campaign
  const [busy, setBusy] = useState(false)

  if (!valid) return <p className="text-muted-foreground">Kampanye tidak ditemukan.</p>
  if (isLoading) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-64" /></div>
  if (error || !campaign) return <div className="space-y-4">
    <p className="text-muted-foreground">{error instanceof Error ? error.message : 'Kampanye tidak ditemukan.'}</p>
    <Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
  </div>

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

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground"><Link to="/admin/kampanye"><ArrowLeft />Kampanye</Link></Button>
        <h1 className="text-2xl font-semibold tracking-tight">{campaign.title}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant={CAMPAIGN_STATUS[campaign.status].variant}>{CAMPAIGN_STATUS[campaign.status].label}</Badge>
          {campaign.status === 'published' && !campaign.listed && <Badge variant="outline">Tidak di daftar</Badge>}
          <span>{campaign.category}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {ACTIONS[campaign.status]?.map(entry => <Button key={entry.action} disabled={busy} variant={entry.action === 'publish' ? 'default' : 'outline'}
          onClick={() => void act(entry.action, entry.done)}>{entry.label}</Button>)}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label="Aksi lain"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => { void navigator.clipboard.writeText(`${window.location.origin}${campaignPath(campaign.slug)}`); toast.success('Tautan disalin.') }}>
              <Copy />Salin tautan
            </DropdownMenuItem>
            {campaign.status === 'draft' && <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => { if (window.confirm('Hapus kampanye ini?')) void remove() }}>Hapus kampanye…</DropdownMenuItem>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <Basics campaign={campaign} categories={categoryData?.categories ?? []} />

    <Card>
      <CardHeader><CardTitle>Berikutnya</CardTitle>
        <CardDescription>Cerita dan kabar, formulir donasi, serta pembayaran diatur di bagian berikutnya.</CardDescription></CardHeader>
    </Card>
  </div>
}

/** The basics form: what the campaign is, where it lives, until when, and how much it asks for. */
function Basics({ campaign, categories }: { campaign: CampaignDetail; categories: Category[] }) {
  const client = useQueryClient()
  const [state, setState] = useState<{ busy: boolean; error: string; ok: string }>({ busy: false, error: '', ok: '' })
  const [unlimited, setUnlimited] = useState(campaign.target === null)
  const [listed, setListed] = useState(campaign.listed)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setState({ busy: true, error: '', ok: '' })
    try {
      const { campaign: next } = await request<{ campaign: CampaignDetail }>(`/api/admin/kampanye/${campaign.id}`, 'PUT', {
        slug: String(data.get('slug') ?? ''),
        title: data.get('title'),
        categoryId: Number(data.get('categoryId')),
        currency: data.get('currency'),
        target: unlimited ? null : data.get('target'),
        deadline: data.get('deadline') || null,
        location: data.get('location'),
        locationUrl: data.get('locationUrl'),
        listed,
      })
      client.setQueryData([`/api/admin/kampanye/${campaign.id}`], { campaign: next })
      setState({ busy: false, error: '', ok: 'Dasar kampanye tersimpan.' })
    } catch (failure) { setState({ busy: false, error: failure instanceof Error ? failure.message : 'Gagal menyimpan.', ok: '' }) }
  }

  return <Card>
    <CardHeader><CardTitle>Dasar kampanye</CardTitle>
      <CardDescription>Judul, kategori, target, dan lokasi tampil di halaman publik kampanye.</CardDescription></CardHeader>
    <CardContent>
      <form onSubmit={submit} className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor="campaign-title">Judul</Label>
          <Input id="campaign-title" name="title" defaultValue={campaign.title} required maxLength={160} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="campaign-category">Kategori</Label>
            <CategorySelect categories={categories} name="categoryId" id="campaign-category" defaultValue={campaign.categoryId} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-currency">Mata uang</Label>
            <Select name="currency" defaultValue={campaign.currency}>
              <SelectTrigger id="campaign-currency" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="IDR">Rupiah (Rp)</SelectItem>
                <SelectItem value="MYR">Ringgit (RM)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="campaign-slug">Alamat halaman</Label>
          <div className="flex min-w-0 items-center rounded-md border border-input shadow-xs focus-within:ring-[3px] focus-within:ring-ring/50">
            <span className="shrink-0 border-r bg-muted px-3 py-1.5 text-sm text-muted-foreground">/k/</span>
            <Input id="campaign-slug" name="slug" className="h-9 rounded-none border-0 shadow-none focus-visible:ring-0" defaultValue={campaign.slug} required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" />
          </div>
          <p className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung. Alamat lama tetap mengarah ke kampanye ini.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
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
            <Label htmlFor="campaign-deadline">Berakhir</Label>
            <Input id="campaign-deadline" name="deadline" type="date" defaultValue={campaign.deadline ?? ''} />
            <p className="text-xs text-muted-foreground">Kosongkan untuk kampanye tanpa batas waktu.</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="campaign-location">Lokasi</Label>
            <Input id="campaign-location" name="location" defaultValue={campaign.location} maxLength={160} placeholder="cth: Padang, Sumatera Barat" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="campaign-location-url">Tautan peta</Label>
            <Input id="campaign-location-url" name="locationUrl" defaultValue={campaign.locationUrl} maxLength={500} type="url" placeholder="https://maps.google.com/…" />
          </div>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={listed} onCheckedChange={value => setListed(value === true)} />
          <span>Tampil di daftar kampanye publik
            <span className="block text-xs text-muted-foreground">Kalau mati, kampanye hanya bisa dibuka lewat tautan langsung. Kategori privat selalu tersembunyi dari daftar.</span>
          </span>
        </label>
        {state.error && <Alert variant="destructive" role="alert"><AlertDescription>{state.error}</AlertDescription></Alert>}
        {state.ok && <Alert role="status"><AlertDescription>{state.ok}</AlertDescription></Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={state.busy}>{state.busy ? 'Menyimpan…' : 'Simpan dasar'}</Button>
          <span className="text-xs text-muted-foreground">
            Terbit {campaign.publishedAt ? when.format(campaign.publishedAt) : 'belum'} · Diarsipkan {campaign.archivedAt ? when.format(campaign.archivedAt) : 'belum'}
          </span>
        </div>
      </form>
    </CardContent>
  </Card>
}
