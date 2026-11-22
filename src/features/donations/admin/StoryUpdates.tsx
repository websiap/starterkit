/** @jsxImportSource react */
// "Cerita & kabar" (INVENTORY 2.5, 2.9), as in the prototype's workspace section: a Cerita tab with the story
// source and its "Yang diizinkan" card, and a "Kabar terbaru" tab with the update list. The editor sends HTML; the
// Durable Object sanitizes it with the phase 0 sanitizer before storing, and the preview shows exactly what a save
// would keep. The toolbar rich-text editor arrives with the workspace slice; this is its source.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { showDeadline, type CampaignDetail, type CampaignUpdate, type UpdateInput } from '@/features/donations/contract'
import { Button } from '@/ui/components/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

const UPDATES = `/api/admin/kampanye`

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

/** The story: an HTML source the server sanitizes, a preview of the result, and the save. */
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
        <Textarea value={text} onChange={event => setText(event.target.value)} rows={12} spellCheck={false}
          aria-label="Cerita (HTML)" className="font-mono text-xs" />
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
      <Card>
        <CardHeader><CardTitle className="text-base">Yang diizinkan</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">Paragraf, judul, tebal/miring, daftar, tautan, gambar yang diunggah, dan video YouTube/Vimeo.</p>
          <p className="text-muted-foreground">Teks yang ditempel dari Word atau web masuk sebagai teks biasa.</p>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Tulis dengan HTML terbatas. Gambar yang diunggah dan editor bergaya hadir dengan penyimpanan aset kampanye.
      </p>
    </div>
  </div>
}

/** Renders sanitized rich text. The HTML comes from the server's sanitizer, never from the visitor. */
export function StoryBody({ html }: { html: string }) {
  // eslint-disable-next-line react/no-danger -- the sanitizer produced this HTML; see content.ts.
  return <div className="story-body space-y-3 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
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

/** Writes a new update or edits an existing one; the body is sanitized by the server. */
function UpdateDialog({ campaignId, update, onClose, onSaved }: {
  campaignId: number; update: CampaignUpdate | null; onClose: () => void; onSaved: (updates: CampaignUpdate[]) => void
}) {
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
    <div className="space-y-2">
      <Label htmlFor="update-body">Isi (HTML terbatas)</Label>
      <Textarea id="update-body" name="body" rows={8} spellCheck={false} className="font-mono text-xs" defaultValue={update?.body ?? ''} required />
    </div>
  </FormDialog>
}
