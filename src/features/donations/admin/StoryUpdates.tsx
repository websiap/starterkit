/** @jsxImportSource react */
// The "Cerita & kabar" section of a campaign's workspace (INVENTORY 2.5, 2.9; prototype app-workspace.html): a Cerita
// tab with the constrained rich-text editor and its "Yang diizinkan" card, a "Kabar terbaru" tab, and the campaign's
// page options (INVENTORY 2.25), which override the institution-wide defaults. The editor only produces HTML the
// sanitizer keeps, and the Durable Object sanitizes again on save; the preview shows exactly what a save would keep,
// so nothing typed here reaches the page as-is (DESIGN §6: no arbitrary HTML or settings).
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { showDeadline, pageOptionsInput, type CampaignDetail, type CampaignUpdate, type PageOptionsInput, type UpdateInput } from '@/features/donations/contract'
import { RichText, RICH_STYLES } from '@/features/donations/admin/RichText'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

const UPDATES = `/api/admin/kampanye`

/** Uploads a file as multipart/form-data and answers the JSON, or throws the server's error. */
async function uploadFile(path: string, field: string, file: File): Promise<Record<string, string>> {
  const form = new FormData()
  form.set('file', file)
  const response = await fetch(path, { method: 'POST', body: form })
  const body = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Gagal mengunggah.')
  return body
}

/** The story tab and the updates tab of one campaign, as the prototype lays them out. */
export function StoryUpdates({ campaign }: { campaign: CampaignDetail }) {
  const { data } = useQuery<{ updates: CampaignUpdate[] }>({ queryKey: [`${UPDATES}/${campaign.id}/kabar`] })
  return <div className="space-y-4">
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">Cerita &amp; kabar</h2>
      <p className="text-sm text-muted-foreground">Isi halaman kampanye. Teks dibersihkan saat disimpan: skrip, gaya, dan sisipan sembarang dibuang.</p>
    </div>
    <Tabs defaultValue="cerita">
      <TabsList>
        <TabsTrigger value="cerita">Cerita</TabsTrigger>
        <TabsTrigger value="kabar">Kabar terbaru{data ? <span className="ml-1 rounded-full bg-muted px-1.5 text-xs tabular-nums">{data.updates.length}</span> : null}</TabsTrigger>
      </TabsList>
      <TabsContent value="cerita"><Story campaign={campaign} /></TabsContent>
      <TabsContent value="kabar" className="space-y-3"><Updates campaignId={campaign.id} /></TabsContent>
    </Tabs>
  </div>
}

/** The story: the constrained editor, a preview of the sanitized result, and the save. */
function Story({ campaign }: { campaign: CampaignDetail }) {
  const [text, setText] = useState(campaign.story)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(save: boolean) {
    setBusy(true)
    try {
      if (save) {
        const { story } = await request<{ story: string }>(`${UPDATES}/${campaign.id}/cerita`, 'PUT', { html: text })
        setText(story)
        setPreview(null)
        toast.success('Cerita disimpan.')
      } else {
        const { html } = await request<{ html: string }>(`${UPDATES}/${campaign.id}/cerita`, 'POST', { html: text })
        setPreview(html)
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.') }
    setBusy(false)
  }

  return <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
    <Card>
      <CardContent className="space-y-3 pt-6">
        <RichText value={text} onChange={setText} label="Isi cerita" video minRows={64}
          onImage={file => uploadFile('/api/admin/gambar', 'file', file).then(body => body.path!)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void run(false)}>Pratinjau</Button>
          <Button disabled={busy} onClick={() => void run(true)}>Simpan</Button>
        </div>
        {preview !== null && <div className="space-y-2 rounded-md border p-4">
          <p className="text-xs font-medium text-muted-foreground">Pratinjau (yang tersimpan):</p>
          <StoryBody html={preview} />
        </div>}
      </CardContent>
    </Card>
    <div className="space-y-4">
      <CoverCard campaign={campaign} />
      <PageOptionsCard campaign={campaign} />
      <Card>
        <CardHeader><CardTitle className="text-base">Yang diizinkan</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">Paragraf, judul, tebal/miring, daftar, tautan, gambar yang diunggah, dan video YouTube/Vimeo.</p>
          <p className="text-muted-foreground">Teks yang ditempel dari Word atau web masuk sebagai teks biasa.</p>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Gambar diunggah ke penyimpanan aset dan disisipkan dengan tautannya sendiri.
      </p>
    </div>
  </div>
}

/** Renders sanitized rich text. The HTML comes from the server's sanitizer, never from the visitor. */
export function StoryBody({ html }: { html: string }) {  // eslint-disable-next-line react/no-danger -- the sanitizer produced this HTML; see content.ts.
  return <div className={`story-body space-y-3 text-sm leading-relaxed ${RICH_STYLES}`} dangerouslySetInnerHTML={{ __html: html }} />
}

/** The campaign's cover (prototype app-workspace.html): a 16:9 image, replaced through a file picker. The upload
 *  stages the image into the public bucket and attaches it; the previous cover is claimed for the cleanup job. */
function CoverCard({ campaign }: { campaign: CampaignDetail }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function replace(file: File) {
    setBusy(true); setError('')
    try {
      await uploadFile(`${UPDATES}/${campaign.id}/sampul`, 'file', file)
      client.invalidateQueries({ queryKey: [`${UPDATES}`] })
      toast.success('Sampul diganti.')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Gagal mengunggah.') }
    setBusy(false)
  }
  return <Card>
    <CardHeader><CardTitle className="text-base">Sampul</CardTitle></CardHeader>
    <CardContent className="space-y-2">
      <div className="relative aspect-video overflow-hidden rounded-lg border bg-gradient-to-br from-primary/30 via-primary/10 to-accent">
        {campaign.cover && <img src={campaign.cover} alt={`Sampul ${campaign.title}`} className="size-full object-cover" />}
        <label className="absolute inset-x-0 bottom-0 flex cursor-pointer items-center justify-between gap-2 bg-gradient-to-t from-black/50 p-3 text-xs text-white">
          <span>{busy ? 'Mengunggah…' : 'JPEG, PNG, atau WebP, maksimal 5 MB'}</span>
          <span className="rounded-md border border-white/40 px-2 py-1">Ganti sampul</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy}
            onChange={event => { const file = event.target.files?.[0]; if (file) void replace(file); event.target.value = '' }} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Rasio 16:9 tampil paling baik; gambar ini juga dipakai saat tautan dibagikan.</p>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    </CardContent>
  </Card>
}

/** The campaign's page options (INVENTORY 2.25): how its public page arranges its sections, and whether a long story
 *  is cut with a "Baca selengkapnya" expander. "Ikuti pengaturan institusi" follows the defaults the administrator
 *  sets in Pengaturan → Halaman kampanye; a choice here overrides them for this campaign only. The options are a
 *  fixed allowlist — a campaign never carries free-form settings (DESIGN §6). */
function PageOptionsCard({ campaign }: { campaign: CampaignDetail }) {
  const client = useQueryClient()
  const settings = useQuery<{ settings: Record<string, { value: unknown }> }>({ queryKey: ['/api/admin/settings'] })
  const [menuType, setMenuType] = useState<'tab' | 'list' | null>(campaign.menuType)
  const [readmore, setReadmore] = useState<boolean | null>(campaign.readmore)
  const globalMenu = settings.data?.settings['donations.campaignMenuType']?.value === 'list' ? 'list' : 'tab'
  const globalReadmore = settings.data?.settings['donations.campaignReadmore']?.value !== false
  const dirty = menuType !== campaign.menuType || readmore !== campaign.readmore

  async function save() {
    // pageOptionsInput re-checks what the selects produced; the server validates again.
    const input = pageOptionsInput({ menuType, readmore })
    if (!input) return
    const { campaign: saved } = await request<{ campaign: CampaignDetail }>(`${UPDATES}/${campaign.id}/tampilan`, 'PUT', input)
    client.invalidateQueries({ queryKey: [`${UPDATES}`] })
    setMenuType(saved.menuType)
    setReadmore(saved.readmore)
    toast.success('Tampilan halaman disimpan.')
  }

  return <Card>
    <CardHeader>
      <CardTitle className="text-base">Tampilan halaman</CardTitle>
      <CardDescription>Cara halaman kampanye ini menyusun bagiannya. Bawaannya diatur di Pengaturan → Halaman kampanye.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="page-menu">Susunan bagian</Label>
        <Select value={menuType ?? 'default'} onValueChange={value => setMenuType(value === 'default' ? null : value as 'tab' | 'list')}>
          <SelectTrigger id="page-menu" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi ({globalMenu === 'tab' ? 'Tab' : 'Bersusun'})</SelectItem>
            <SelectItem value="tab">Tab</SelectItem>
            <SelectItem value="list">Bersusun</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="page-readmore">Cerita panjang</Label>
        <Select value={readmore === null ? 'default' : readmore ? 'cut' : 'full'} onValueChange={value => setReadmore(value === 'default' ? null : value === 'cut')}>
          <SelectTrigger id="page-readmore" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi ({globalReadmore ? 'dipotong' : 'utuh'})</SelectItem>
            <SelectItem value="cut">Potong dengan “Baca selengkapnya”</SelectItem>
            <SelectItem value="full">Tampilkan utuh</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button size="sm" disabled={!dirty} onClick={() => void save()}>Simpan</Button>    </CardContent>
  </Card>
}

/** The updates ("kabar"), newest shown date first; a date may be set into the past. */
function Updates({ campaignId }: { campaignId: number }) {
  const client = useQueryClient()
  const { data, isLoading } = useQuery<{ updates: CampaignUpdate[] }>({ queryKey: [`${UPDATES}/${campaignId}/kabar`] })
  const [writing, setWriting] = useState<CampaignUpdate | 'new' | null>(null)
  const [deleting, setDeleting] = useState<CampaignUpdate | null>(null)

  async function remove(id: number) {
    const { updates } = await request<{ updates: CampaignUpdate[] }>(`${UPDATES}/${campaignId}/kabar/${id}`, 'DELETE')
    client.setQueryData([`${UPDATES}/${campaignId}/kabar`], { updates })
    toast.success('Kabar dihapus.')
  }

  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Tampil di tab Kabar, terbaru di atas. Tanggal tampil boleh diisi mundur, misalnya untuk kabar penyaluran yang terlambat ditulis.</p>
      <Button onClick={() => setWriting('new')}><Plus />Tulis kabar</Button>
    </div>
    {isLoading && <Skeleton className="h-24" />}
    {data && !data.updates.length && <p className="text-sm text-muted-foreground">Belum ada kabar.</p>}
    <div className="space-y-3">
      {data?.updates.map(update => <div key={update.id} className="space-y-1.5 rounded-xl border p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-muted-foreground">{showDeadline(update.shownAt)}</p>
            <p className="font-medium">{update.title}</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Aksi untuk ${update.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setWriting(update)}>Ubah</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(update)}>Hapus…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <StoryBody html={update.body} />
      </div>)}
    </div>
    {writing && <UpdateDialog campaignId={campaignId} update={writing === 'new' ? null : writing}
      onClose={() => setWriting(null)}
      onSaved={updates => { client.setQueryData([`${UPDATES}/${campaignId}/kabar`], { updates }); setWriting(null) }} />}
    {deleting && <ConfirmDialog open onOpenChange={() => setDeleting(null)} destructive title={`Hapus kabar "${deleting.title}"?`}
      description="Halaman kampanye berhenti menampilkannya begitu saja." confirmLabel="Hapus"
      onConfirm={() => remove(deleting.id)} />}
  </>
}

/** Writes a new update or edits an existing one; the body is sanitized by the server. The body travels through the
 *  constrained editor as a hidden field, so the form keeps its one submit path. */
function UpdateDialog({ campaignId, update, onClose, onSaved }: {
  campaignId: number; update: CampaignUpdate | null; onClose: () => void; onSaved: (updates: CampaignUpdate[]) => void
}) {
  const [body, setBody] = useState(update?.body ?? '')

  async function submit(data: FormData) {
    const input: UpdateInput = {
      title: String(data.get('title') ?? ''),
      body: String(data.get('body') ?? ''),
      shownAt: (data.get('shownAt') as string) || null,
    }
    const path = update ? `${UPDATES}/${campaignId}/kabar/${update.id}` : `${UPDATES}/${campaignId}/kabar`
    const { updates } = await request<{ updates: CampaignUpdate[] }>(path, update ? 'PUT' : 'POST', input)
    onSaved(updates)
  }

  return <FormDialog title={update ? `Ubah kabar` : 'Tulis kabar'}
    description="Tampil di tab Kabar di halaman kampanye."
    submit="Simpan" busyLabel="Menyimpan…" onClose={onClose} onSubmit={submit}>
    <div className="space-y-2">
      <Label htmlFor="update-title">Judul</Label>
      <Input id="update-title" name="title" defaultValue={update?.title ?? ''} required maxLength={160} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="update-shown">Tanggal tampil</Label>
      <Input id="update-shown" name="shownAt" type="date" defaultValue={update?.shownAt ?? ''} />
      <p className="text-xs text-muted-foreground">Kosongkan untuk hari ini. Boleh diisi mundur.</p>
    </div>
    <RichText value={body} onChange={setBody} label="Isi kabar" minRows={40} />
    <input type="hidden" name="body" value={body} />
  </FormDialog>
}

