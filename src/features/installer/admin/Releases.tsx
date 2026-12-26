/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CircleAlert, ExternalLink, ImageUp, Plus, Search, Star, Tags, Trash2, X } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { queryClient, request, RequestError } from '@/ui/shared'
import { APP_LIMITS, EMPTY_PAGE, screenshotUrl, shownNotes, slugifyTag, TAG_LIMITS, type AdminApp, type AdminTag, type AppInput, type InstallationsSummary } from '../contract'
import { APP_ICONS, DEFAULT_ICON, DEFAULT_TAG_ICON, type AppIconKey } from '../icons'
import { AppIcon, AppIconSvg } from '../app/AppIcon'
import { AppPageFields } from './AppPageFields'
import { Screenshots } from './Screenshots'

// `/admin/rilis`: what members see of each usecase in the RELEASES bucket. New usecases stay hidden until published.

const ENDPOINT = '/api/admin/releases'
type Filter = 'all' | 'visible' | 'draft' | 'behind'

function status(app: AdminApp): { label: string; variant: 'default' | 'secondary' | 'outline' } {
  if (!app.settings) return { label: 'Baru, belum diterbitkan', variant: 'outline' }
  return app.settings.visible ? { label: 'Tampil', variant: 'default' } : { label: 'Tersembunyi', variant: 'secondary' }
}

const offeredOf = (app: AdminApp) => app.settings?.follow_latest ? app.latestCompleteVersion : app.settings?.offered_version ?? null
const hasNewer = (app: AdminApp) => !app.settings?.follow_latest && !!offeredOf(app) && offeredOf(app) !== app.versions[0]

const draftOf = (app: AdminApp): AppInput => app.settings
  ? { visible: app.settings.visible, offered_version: app.settings.offered_version, follow_latest: app.settings.follow_latest, title: app.settings.title, description: app.settings.description, sort: app.settings.sort, featured: app.settings.featured, icon: app.settings.icon, tags: app.settings.tags, page: app.settings.page }
  : { visible: false, offered_version: app.latest.version, follow_latest: false, title: null, description: null, sort: 0, featured: false, icon: DEFAULT_ICON, tags: [], page: EMPTY_PAGE }

/** Sends the screenshot form: a file, or `remove`. Multipart, as the route asks. */
async function sendScreenshot(usecase: string, file: File | null) {
  const form = new FormData()
  if (file) form.append('file', file)
  else form.append('remove', '1')
  const response = await fetch(`${ENDPOINT}/${usecase}/screenshot`, { method: 'POST', body: form })
  const body = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Gagal menyimpan gambar.')
  await queryClient.invalidateQueries()
}

function ReleaseEditorSheet({ app, allTags, onClose }: { app: AdminApp | null; allTags: AdminTag[]; onClose: () => void }) {
  const initialDraft = useMemo(() => app ? draftOf(app) : null, [app?.usecase, app?.settings?.updated_at])
  const [draft, setDraft] = useState<AppInput | null>(initialDraft)
  // Typed notes by version, until they are saved.
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [chosenNotes, setChosenNotes] = useState<string | null>(null)
  const [tagQuery, setTagQuery] = useState('')
  const [pendingTags, setPendingTags] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft(initialDraft)
    setTagQuery('')
    setPendingTags({})
    setNotes({})
    setChosenNotes(null)
  }, [initialDraft])

  const version = app && draft ? (draft.follow_latest ? app.latestCompleteVersion : draft.offered_version) : null
  const notesVersion = chosenNotes ?? version ?? app?.versions[0] ?? null
  const savedNotes = (of: string) => app?.notes[of] ?? ''
  const changedNotes = Object.entries(notes).filter(([of, text]) => text.trim() !== savedNotes(of).trim())
  const withoutNotes = app?.versions.filter(of => !shownNotes(notes[of] ?? savedNotes(of), app.packageNotes?.[of])) ?? []
  const packageText = notesVersion ? app?.packageNotes?.[notesVersion] : undefined
  const ownText = notesVersion ? notes[notesVersion] ?? savedNotes(notesVersion) : ''

  const needsVersion = !!draft && (draft.visible || draft.follow_latest) && !version
  const dirty = !!draft && !!initialDraft && (JSON.stringify(draft) !== JSON.stringify(initialDraft) || changedNotes.length > 0)
  const set = <K extends keyof AppInput>(key: K, value: AppInput[K]) => setDraft(old => old ? ({ ...old, [key]: value }) : old)

  const tagBySlug = useMemo(() => {
    const map = new Map<string, { slug: string; name: string; icon: AppIconKey; pinned: boolean }>(
      allTags.map(tag => [tag.slug, { slug: tag.slug, name: tag.name, icon: tag.icon, pinned: tag.pinned }]),
    )
    for (const [slug, name] of Object.entries(pendingTags)) {
      if (!map.has(slug)) map.set(slug, { slug, name, icon: DEFAULT_TAG_ICON, pinned: false })
    }
    return map
  }, [allTags, pendingTags])

  function addTag(slug: string) {
    if (!draft) return
    if (draft.tags.includes(slug)) {
      setTagQuery('')
      return
    }
    if (draft.tags.length >= TAG_LIMITS.maxPerApp) {
      toast.error(`Maksimal ${TAG_LIMITS.maxPerApp} tag per aplikasi.`)
      return
    }
    set('tags', [...draft.tags, slug])
    setTagQuery('')
  }

  function removeTag(slug: string) {
    if (!draft) return
    set('tags', draft.tags.filter(entry => entry !== slug))
  }

  const trimmedQuery = tagQuery.trim().slice(0, TAG_LIMITS.name)
  const candidateSlug = slugifyTag(trimmedQuery)
  const canCreateInline = !!candidateSlug && !tagBySlug.has(candidateSlug)
  const availableTags = useMemo(() => {
    const needle = trimmedQuery.toLowerCase()
    const selected = new Set(draft?.tags ?? [])
    const combined = [
      ...allTags.map(tag => ({ slug: tag.slug, name: tag.name, icon: tag.icon, pinned: tag.pinned })),
      ...Object.entries(pendingTags)
        .filter(([slug]) => !allTags.some(tag => tag.slug === slug))
        .map(([slug, name]) => ({ slug, name, icon: DEFAULT_TAG_ICON, pinned: false })),
    ]
    return combined.filter(tag => !selected.has(tag.slug) && (!needle || tag.name.toLowerCase().includes(needle) || tag.slug.includes(needle)))
  }, [allTags, pendingTags, draft?.tags, trimmedQuery])

  function addInlineTag() {
    if (!draft || !candidateSlug) return
    if (draft.tags.length >= TAG_LIMITS.maxPerApp) {
      toast.error(`Maksimal ${TAG_LIMITS.maxPerApp} tag per aplikasi.`)
      return
    }
    if (!tagBySlug.has(candidateSlug)) {
      setPendingTags(old => ({ ...old, [candidateSlug]: trimmedQuery || candidateSlug }))
    }
    addTag(candidateSlug)
  }

  async function save() {
    if (!app || !draft) return
    if (needsVersion) {
      toast.error(draft.follow_latest ? 'Belum ada rilis lengkap untuk ditawarkan.' : 'Pilih versi sebelum menampilkan aplikasi.')
      return
    }
    setBusy(true)
    try {
      const serverSlugs = new Set(allTags.map(tag => tag.slug))
      for (const slug of draft.tags) {
        if (!serverSlugs.has(slug) && pendingTags[slug]) {
          try {
            await request('/api/admin/tags', 'POST', { name: pendingTags[slug], slug, icon: DEFAULT_TAG_ICON, sort: 0, pinned: false })
          } catch (error) {
            if (!(error instanceof RequestError && error.status === 409)) throw error
          }
        }
      }
      await request(`${ENDPOINT}/${app.usecase}`, 'PUT', draft)
      for (const [of, text] of changedNotes) await request(`${ENDPOINT}/${app.usecase}/notes/${of}`, 'PUT', { notes: text })
      toast.success(`${draft.title ?? app.latest.title ?? app.usecase} disimpan.`)
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  async function screenshot(chosen: File | null) {
    if (!app) return
    setBusy(true)
    try { await sendScreenshot(app.usecase, chosen); toast.success(chosen ? 'Gambar disimpan.' : 'Gambar dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan gambar.') }
    finally { setBusy(false); if (file.current) file.current.value = '' }
  }

  return <FormSheet open={app !== null} onOpenChange={open => { if (!open) onClose() }}
    title={app ? (app.settings?.title ?? app.latest.title ?? app.usecase) : ''}
    description={app ? `${app.usecase} · ${app.versions.length} versi di bucket` : undefined}
    dirty={dirty} busy={busy} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}
    footer={app?.settings?.visible ? <Button type="button" variant="ghost" size="sm" asChild><a href={`/aplikasi/${app.usecase}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat halamannya</a></Button> : undefined}>
    {app && draft && <>
      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="visible">Tampilkan ke pengguna</Label>
          <p className="text-xs text-muted-foreground">Muncul di katalog dan halaman depan. Yang tersembunyi tetap bisa diperbarui oleh yang sudah memasangnya.</p>
        </div>
        <Switch id="visible" checked={draft.visible} onCheckedChange={checked => set('visible', checked)} />
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="follow-latest">Ikuti rilis terbaru</Label>
          <p id="follow-latest-help" className="text-xs text-muted-foreground">Tawarkan rilis terbaru setelah semua berkasnya tersedia. Pengguna tetap memilih kapan memperbarui.</p>
        </div>
        <Switch id="follow-latest" aria-describedby="follow-latest-help" checked={draft.follow_latest} onCheckedChange={checked => set('follow_latest', checked)} />
      </div>

      <div className="space-y-2">
        {draft.follow_latest ? <p className="text-sm">Versi yang ditawarkan: <strong>{version ?? 'Belum ada rilis lengkap'}</strong></p> : <>
          <Label htmlFor="offered-version">Versi yang ditawarkan</Label>
          <Select value={version ?? ''} onValueChange={value => set('offered_version', value || null)}>
            <SelectTrigger id="offered-version" className="w-full"><SelectValue placeholder="Pilih versi" /></SelectTrigger>
            <SelectContent>{app.versions.map((entry, index) => <SelectItem key={entry} value={entry}>{entry}{index === 0 ? ' (terbaru)' : ''}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Pengguna memasang dan memperbarui ke versi ini. Menawarkan versi yang lebih lama tidak menurunkan aplikasi yang sudah lebih baru.</p>
        </>}
      </div>

      {notesVersion && <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Catatan rilis</legend>
        <Select value={notesVersion} onValueChange={setChosenNotes}>
          <SelectTrigger className="w-full" aria-label="Versi yang dicatat"><SelectValue /></SelectTrigger>
          <SelectContent>{app.versions.map(entry => <SelectItem key={entry} value={entry}>{entry}{entry === version ? ' (ditawarkan)' : ''}{withoutNotes.includes(entry) ? ' · belum ada catatan' : ''}</SelectItem>)}</SelectContent>
        </Select>
        {packageText && !ownText.trim() && <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
          <p className="text-xs font-medium">Catatan dari rilis, sedang dipakai</p>
          <p className="max-h-48 overflow-y-auto text-sm whitespace-pre-line text-muted-foreground wrap-anywhere">{packageText}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setNotes(old => ({ ...old, [notesVersion]: packageText }))}>Salin untuk diubah</Button>
        </div>}
        <Textarea aria-label={`Catatan rilis ${notesVersion}`} aria-describedby="notes-help" value={ownText} maxLength={APP_LIMITS.notes} rows={6}
          placeholder={packageText ? undefined : '- Daftar tagihan bisa diunduh ke Excel.\n- Masuk tidak lagi gagal di HP lama.'} onChange={event => { const text = event.target.value; setNotes(old => ({ ...old, [notesVersion]: text })) }} />
        <p id="notes-help" className="text-xs text-muted-foreground">Tulis yang terasa oleh pengguna, satu hal per baris, diawali tanda hubung. Tampil di halaman aplikasi dan sebelum memperbarui, setelah versinya ditawarkan.{packageText && (ownText.trim() ? ' Kosongkan untuk kembali memakai catatan dari rilis.' : ' Yang Anda tulis di sini menggantikan catatan dari rilis.')}</p>
        {withoutNotes.length > 0 && <p className="text-xs text-muted-foreground">Belum ada catatan: {withoutNotes.join(', ')}.</p>}
      </fieldset>}

      <div className="space-y-2">
        <Label htmlFor="title">Judul</Label>
        <Input id="title" value={draft.title ?? ''} maxLength={APP_LIMITS.title} placeholder={app.latest.title ?? app.usecase} onChange={event => set('title', event.target.value || null)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">Deskripsi</Label>
        <Textarea id="description" value={draft.description ?? ''} maxLength={APP_LIMITS.description} rows={3} placeholder={app.latest.description ?? ''} onChange={event => set('description', event.target.value || null)} />
        <p className="text-xs text-muted-foreground">Kosongkan untuk memakai teks dari rilis.</p>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="tag-search">Tag ({draft.tags.length}/{TAG_LIMITS.maxPerApp})</Label>
          <Button asChild type="button" variant="link" size="xs" className="h-auto p-0 text-xs">
            <Link to="/admin/tag">Atur filter & ikon tag</Link>
          </Button>
        </div>
        {draft.tags.length > 0 && <div className="flex flex-wrap gap-1.5">
          {draft.tags.map(slug => {
            const meta = tagBySlug.get(slug)
            return <Badge key={slug} variant={meta?.pinned ? 'default' : 'secondary'} className="gap-1 pr-1">
              <AppIconSvg icon={meta?.icon ?? DEFAULT_TAG_ICON} className="size-3" />
              <span>{meta?.name ?? slug}</span>
              <button type="button" aria-label={`Hapus tag ${meta?.name ?? slug}`} className="rounded-full p-0.5 hover:bg-black/15 dark:hover:bg-white/15" onClick={() => removeTag(slug)}>
                <X className="size-3" />
              </button>
            </Badge>
          })}
        </div>}
        <Input id="tag-search" value={tagQuery} maxLength={TAG_LIMITS.name} placeholder="Cari atau ketik tag baru…"
          onChange={event => setTagQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            if (availableTags.length === 1 && !canCreateInline) addTag(availableTags[0]!.slug)
            else if (canCreateInline) addInlineTag()
            else if (candidateSlug && tagBySlug.has(candidateSlug)) addTag(candidateSlug)
          }} />
        {canCreateInline && <Button type="button" size="xs" variant="secondary" className="rounded-full" onClick={addInlineTag}>
          <Plus />Buat tag "{trimmedQuery}"
        </Button>}
        {availableTags.length > 0 && <div className="flex flex-wrap gap-1.5">
          {availableTags.map(tag => <Button key={tag.slug} type="button" size="xs" variant="outline" className="rounded-full" onClick={() => addTag(tag.slug)}>
            <AppIconSvg icon={tag.icon} className="size-3" />{tag.name}{tag.pinned ? ' · Filter' : ''}
          </Button>)}
        </div>}
        <p className="text-xs text-muted-foreground">Satu aplikasi bisa punya hingga {TAG_LIMITS.maxPerApp} tag. Tag yang ditandai sebagai filter tampil di tombol filter utama.</p>
      </div>

      <div className="space-y-2">
        <Label>Ikon <span className="font-normal text-muted-foreground">· {APP_ICONS[draft.icon].label}</span></Label>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-7" role="radiogroup" aria-label="Ikon">
          {(Object.keys(APP_ICONS) as AppIconKey[]).map(key => <button key={key} type="button" role="radio" aria-checked={draft.icon === key} aria-label={APP_ICONS[key].label} title={APP_ICONS[key].label}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl p-1 ring-offset-2 transition ${draft.icon === key ? 'ring-2 ring-primary' : 'opacity-70 hover:opacity-100'}`} onClick={() => set('icon', key)}>
            <AppIcon icon={key} className="size-9" />
          </button>)}
        </div>
      </div>

      <div className="space-y-2">
        <Label>Gambar kartu</Label>
        {app.settings?.screenshot_key && <img src={screenshotUrl(app.usecase, app.settings.screenshot_key)} alt="" className="aspect-[16/10] w-full rounded-lg border object-cover object-top" />}
        <div className="flex flex-wrap gap-2">
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event => { const chosen = event.target.files?.[0]; if (chosen) void screenshot(chosen) }} />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}><ImageUp />{app.settings?.screenshot_key ? 'Ganti gambar' : 'Unggah gambar'}</Button>
          {app.settings?.screenshot_key && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void screenshot(null)}><Trash2 />Hapus</Button>}
        </div>
        <p className="text-xs text-muted-foreground">PNG, JPEG, atau WebP, maksimal 2 MB. Rasio 16:10 (sama dengan kartu di halaman depan). Tanpa gambar, halaman depan menampilkan ikon.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="sort">Urutan</Label>
          <Input id="sort" type="number" step={1} value={draft.sort} onChange={event => set('sort', Math.trunc(Number(event.target.value) || 0))} />
        </div>
        <div className="flex items-end justify-between gap-2 pb-2">
          <Label htmlFor="featured">Unggulan</Label>
          <Switch id="featured" checked={draft.featured} onCheckedChange={checked => set('featured', checked)} />
        </div>
      </div>
      <AppPageFields page={draft.page ?? EMPTY_PAGE} versions={app.versions} offered={version} onChange={page => set('page', page)} />
      {app.settings ? <Screenshots usecase={app.usecase} screenshots={app.settings.screenshots} disabled={busy} />
        : <p className="text-xs text-muted-foreground">Simpan aplikasi ini dulu, lalu tangkapan layarnya bisa ditambahkan.</p>}
      {needsVersion && <Alert variant="destructive"><CircleAlert /><AlertDescription>{draft.follow_latest ? 'Belum ada rilis lengkap untuk ditawarkan.' : 'Pilih versi sebelum menampilkan aplikasi.'}</AlertDescription></Alert>}
    </>}
  </FormSheet>
}

function ReleasesSkeleton() {
  return <div className="grid gap-3 sm:grid-cols-2">
    {Array.from({ length: 4 }, (_, index) => <div key={index} className="flex items-start gap-3 rounded-xl border bg-card p-4">
      <Skeleton className="size-10 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-3/4" />
      </div>
      <Skeleton className="h-5 w-16 rounded-full" />
    </div>)}
  </div>
}

export default function Releases() {
  const { data, error } = useQuery<{ apps: AdminApp[] }>({ queryKey: [ENDPOINT] })
  const tagsQuery = useQuery<{ tags: AdminTag[] }>({ queryKey: ['/api/admin/tags'] })
  const installations = useQuery<{ summary: InstallationsSummary }>({ queryKey: ['/api/admin/installations'] })
  const [editing, setEditing] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const apps = data?.apps ?? []
  const allTags = tagsQuery.data?.tags ?? []
  const tagNameMap = useMemo(() => new Map(allTags.map(tag => [tag.slug, tag.name])), [allTags])
  const app = apps.find(entry => entry.usecase === editing) ?? null

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of installations.data?.summary ?? []) map.set(row.usecase, (map.get(row.usecase) ?? 0) + row.count)
    return map
  }, [installations.data?.summary])

  const behindCount = useMemo(() => apps.filter(hasNewer).length, [apps])
  const visibleCount = useMemo(() => apps.filter(entry => entry.settings?.visible).length, [apps])
  const draftCount = apps.length - visibleCount

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return apps.filter(entry => {
      if (filter === 'visible' && !entry.settings?.visible) return false
      if (filter === 'draft' && entry.settings?.visible) return false
      if (filter === 'behind' && !hasNewer(entry)) return false
      if (!needle) return true
      const title = (entry.settings?.title ?? entry.latest.title ?? '').toLowerCase()
      return title.includes(needle) || entry.usecase.toLowerCase().includes(needle)
    })
  }, [apps, filter, search])

  return <div className="max-w-5xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Rilis</h1>
        <p className="text-muted-foreground">Rilis diunggah oleh alur kerja rilis ke bucket R2 installer. Di sini Anda memilih yang tampil ke pengguna, versi yang ditawarkan, dan cara menampilkannya.</p>
      </div>
      <Button asChild type="button" variant="outline"><Link to="/admin/tag"><Tags />Kelola tag</Link></Button>
    </header>
    {error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <ReleasesSkeleton />
      : !apps.length ? <Card><CardHeader><CardTitle>Belum ada rilis</CardTitle><CardDescription>Jalankan alur kerja rilis untuk sebuah usecase; hasilnya muncul di sini.</CardDescription></CardHeader></Card>
      : <>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Button type="button" size="sm" variant={filter === 'all' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('all')}>Semua ({apps.length})</Button>
            <Button type="button" size="sm" variant={filter === 'visible' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('visible')}>Tampil ({visibleCount})</Button>
            <Button type="button" size="sm" variant={filter === 'draft' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('draft')}>Belum diterbitkan ({draftCount})</Button>
            {behindCount > 0 && <Button type="button" size="sm" variant={filter === 'behind' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('behind')}>Ada versi baru ({behindCount})</Button>}
          </div>
          {apps.length >= 4 && <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari aplikasi…" aria-label="Cari aplikasi" className="pl-9" />
          </div>}
        </div>
        {!filtered.length ? <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada aplikasi yang cocok dengan filter.</p>
          : <div className="grid gap-3 sm:grid-cols-2">{filtered.map(entry => {
            const badge = status(entry)
            const automatic = entry.settings?.follow_latest
            const offered = offeredOf(entry)
            const silent = entry.versions.filter(version => !shownNotes(entry.notes[version], entry.packageNotes?.[version])).length
            const installedCount = counts.get(entry.usecase) ?? 0
            return <button key={entry.usecase} type="button" onClick={() => setEditing(entry.usecase)} className="rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary">
              <span className="flex items-start gap-3">
                <AppIcon icon={entry.settings?.icon ?? DEFAULT_ICON} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">{entry.settings?.title ?? entry.latest.title ?? entry.usecase}{entry.settings?.featured && <Star className="size-3.5 fill-current text-amber-500" aria-label="Unggulan" />}</span>
                  <span className="block text-xs text-muted-foreground">{entry.settings?.tags.length ? `${entry.settings.tags.map(slug => tagNameMap.get(slug) ?? slug).join(', ')} · ` : ''}{entry.usecase} · terbaru {entry.versions[0]}{offered ? ` · ditawarkan ${offered}` : ''}{installedCount > 0 ? ` · ${installedCount} terpasang` : ''}</span>
                  {silent > 0 && <span className="block text-xs text-muted-foreground">{silent === entry.versions.length ? 'Belum ada catatan rilis' : `${silent} dari ${entry.versions.length} versi belum punya catatan`}</span>}
                  {automatic ? <span className="block text-xs text-muted-foreground">Ikuti rilis terbaru</span> : hasNewer(entry) && <span className="block text-xs text-amber-700 dark:text-amber-400">Ada versi lebih baru yang belum ditawarkan.</span>}
                </span>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </span>
            </button>
          })}</div>}
      </>}

    <ReleaseEditorSheet app={app} allTags={allTags} onClose={() => setEditing(null)} />
  </div>
}
