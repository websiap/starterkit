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
import { CTA_MODES, PROOF_POSITIONS, distributionInput, externalUrl, pageOptionsInput, showDeadline, trackingInput, type CampaignDetail, type CampaignDistribution, type CampaignTracking, type CampaignUpdate, type PageOptionsInput, type UpdateInput } from '@/features/donations/contract'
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
      <DistributionCard campaign={campaign} />
      <TrackingCard campaign={campaign} />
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

/**
 * The campaign's distribution (INVENTORY 2.18 social proof, 2.24 call to action): whether its page shows the social
 * proof card, the text and the corner it sits in, how the donate button appears, and the generic external link button
 * that replaced the legacy hard-coded referral. "Ikuti pengaturan institusi" is a null, so clearing an override is the
 * same save as setting one. The text is plain (no markup), and the external link must be an http(s) address.
 */
function DistributionCard({ campaign }: { campaign: CampaignDetail }) {
  const client = useQueryClient()
  const settings = useQuery<{ settings: Record<string, { value: unknown }> }>({ queryKey: ['/api/admin/settings'] })
  const [value, setValue] = useState<CampaignDistribution>(campaign.distribution)
  const [busy, setBusy] = useState(false)
  const institutionProof = settings.data?.settings['donations.proofEnabled']?.value === true
  const institutionCta = CTA_MODES.find(mode => mode.value === settings.data?.settings['donations.ctaMode']?.value)?.label ?? 'Bar mengikuti layar'
  const set = <K extends keyof CampaignDistribution>(key: K, next: CampaignDistribution[K]) => setValue({ ...value, [key]: next })
  const validUrl = !value.externalUrl || externalUrl(value.externalUrl) !== ''
  const dirty = JSON.stringify(value) !== JSON.stringify(campaign.distribution)

  async function save() {
    const input = distributionInput(value)
    if (!input) return
    setBusy(true)
    try {
      await request<{ campaign: CampaignDetail }>(`${UPDATES}/${campaign.id}/distribusi`, 'PUT', input)
      client.invalidateQueries({ queryKey: [UPDATES] })
      setValue(input)
      toast.success('Distribusi disimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    setBusy(false)
  }

  return <Card>
    <CardHeader>
      <CardTitle className="text-base">Distribusi</CardTitle>
      <CardDescription>Social proof dan tombol donasi halaman ini. Bawaannya diatur di Pengaturan → Social proof &amp; tombol donasi.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="dist-proof">Social proof</Label>
        <Select value={value.proofEnabled === null ? 'default' : value.proofEnabled ? 'on' : 'off'}
          onValueChange={next => set('proofEnabled', next === 'default' ? null : next === 'on')}>
          <SelectTrigger id="dist-proof" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi ({institutionProof ? 'tampil' : 'tidak tampil'})</SelectItem>
            <SelectItem value="on">Tampilkan</SelectItem>
            <SelectItem value="off">Jangan tampilkan</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="dist-proof-text">Kalimat social proof</Label>
        <Input id="dist-proof-text" value={value.proofText} maxLength={200} placeholder="Ikuti kalimat institusi"
          onChange={event => set('proofText', event.target.value)} />
        <p className="text-xs text-muted-foreground">{`{nama}, {nominal} dan {kampanye} diisi dari donasi lunas yang nyata.`}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="dist-proof-position">Posisi kartu</Label>
        <Select value={value.proofPosition ?? 'default'} onValueChange={next => set('proofPosition', next === 'default' ? null : next as CampaignDistribution['proofPosition'])}>
          <SelectTrigger id="dist-proof-position" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi</SelectItem>
            {PROOF_POSITIONS.map(position => <SelectItem value={position.value} key={position.value}>{position.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="dist-cta">Tombol ajakan berdonasi</Label>
        <Select value={value.ctaMode ?? 'default'} onValueChange={next => set('ctaMode', next === 'default' ? null : next as CampaignDistribution['ctaMode'])}>
          <SelectTrigger id="dist-cta" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi ({institutionCta})</SelectItem>
            {CTA_MODES.map(mode => <SelectItem value={mode.value} key={mode.value}>{mode.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="dist-external-label">Tombol tautan luar</Label>
        <Input id="dist-external-label" value={value.externalLabel} maxLength={40} placeholder="Misalnya: Donasi lewat Baznas"
          onChange={event => set('externalLabel', event.target.value)} />
        <Input aria-label="Alamat tombol tautan luar" value={value.externalUrl} maxLength={300} placeholder="https://…"
          aria-invalid={!validUrl} onChange={event => set('externalUrl', event.target.value)} />
        {!validUrl && <p className="text-xs text-destructive">Alamat harus diawali https:// atau http://.</p>}
        <p className="text-xs text-muted-foreground">Tampil di kotak donasi sebagai tombol kedua. Kosongkan keduanya untuk menyembunyikannya.</p>
      </div>
      <Button size="sm" disabled={busy || !dirty || !validUrl} onClick={() => void save()}>Simpan</Button>
    </CardContent>
  </Card>
}

/**
 * The campaign's tracking override (INVENTORY 2.17; PLAN phase 8 item 4): its own Meta/TikTok pixel and GTM container, or
 * the institution's. A field left empty falls back to the institution's; "Jangan lacak" turns every tag off on this page.
 * Only ids are editable — there is no place to paste a script — and each is checked by its provider's shape before save.
 */
function TrackingCard({ campaign }: { campaign: CampaignDetail }) {
  const client = useQueryClient()
  const [value, setValue] = useState<CampaignTracking>(campaign.tracking)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(value) !== JSON.stringify(campaign.tracking)
  const set = <K extends keyof CampaignTracking>(key: K, next: CampaignTracking[K]) => setValue({ ...value, [key]: next })
  const valid = (!value.metaPixelId || /^\d{6,20}$/.test(value.metaPixelId))
    && (!value.tiktokPixelId || /^[A-Za-z0-9-]{6,32}$/.test(value.tiktokPixelId))
    && (!value.gtmId || /^GTM-[A-Za-z0-9]{4,12}$/i.test(value.gtmId))

  async function save() {
    const input = trackingInput(value)
    if (!input) return
    setBusy(true)
    try {
      const { campaign: saved } = await request<{ campaign: CampaignDetail }>(`${UPDATES}/${campaign.id}/pelacakan`, 'PUT', input)
      setValue(saved.tracking)
      client.invalidateQueries({ queryKey: [UPDATES] })
      toast.success('Pelacakan disimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    setBusy(false)
  }

  return <Card>
    <CardHeader>
      <CardTitle className="text-base">Pelacakan</CardTitle>
      <CardDescription>Pixel untuk halaman kampanye ini. Bawaannya diatur di Pengaturan → Pelacakan &amp; analitik.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="track-enabled">Pelacakan halaman ini</Label>
        <Select value={value.enabled === null ? 'default' : value.enabled ? 'on' : 'off'}
          onValueChange={next => set('enabled', next === 'default' ? null : next === 'on')}>
          <SelectTrigger id="track-enabled" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Ikuti pengaturan institusi</SelectItem>
            <SelectItem value="on">Aktifkan</SelectItem>
            <SelectItem value="off">Jangan lacak halaman ini</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="track-meta">Meta Pixel ID</Label>
        <Input id="track-meta" value={value.metaPixelId} maxLength={20} inputMode="numeric" placeholder="Kosongkan untuk ikut institusi"
          aria-invalid={!!value.metaPixelId && !/^\d{6,20}$/.test(value.metaPixelId)} onChange={event => set('metaPixelId', event.target.value.trim())} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="track-tiktok">TikTok Pixel ID</Label>
        <Input id="track-tiktok" value={value.tiktokPixelId} maxLength={32} placeholder="Kosongkan untuk ikut institusi"
          onChange={event => set('tiktokPixelId', event.target.value.trim())} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="track-gtm">Google Tag Manager</Label>
        <Input id="track-gtm" value={value.gtmId} maxLength={32} placeholder="GTM-XXXXXXX"
          onChange={event => set('gtmId', event.target.value.trim())} />
      </div>
      <p className="text-xs text-muted-foreground">Skrip baru dimuat setelah pengunjung menyetujui pelacakan, dan halaman invoice tidak pernah memuatnya.</p>
      <Button size="sm" disabled={busy || !dirty || !valid} onClick={() => void save()}>Simpan</Button>
    </CardContent>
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

