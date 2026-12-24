/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CircleAlert, Plus, Tags as TagsIcon, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { request } from '@/ui/shared'
import { slugifyTag, TAG_LIMITS, TAG_SLUG, type AdminTag, type TagInput } from '../contract'
import { APP_ICONS, DEFAULT_TAG_ICON, type AppIconKey } from '../icons'
import { AppIcon } from '../app/AppIcon'

// `/admin/tag`: manage catalog tags, their icons, sort order, and which ones appear as filter chips (`pinned`).

const ENDPOINT = '/api/admin/tags'
type Filter = 'all' | 'pinned' | 'unpinned'

const emptyDraft = (): TagInput => ({ slug: '', name: '', icon: DEFAULT_TAG_ICON, sort: 0, pinned: false, technical: false })

function TagEditorSheet({ tag, creating, onClose }: { tag: AdminTag | null; creating: boolean; onClose: () => void }) {
  const open = creating || tag !== null
  const initial = useMemo<TagInput>(
    () => tag ? { slug: tag.slug, name: tag.name, icon: tag.icon, sort: tag.sort, pinned: tag.pinned, technical: tag.technical } : emptyDraft(),
    [tag?.slug, tag?.updated_at, creating],
  )
  const [draft, setDraft] = useState<TagInput>(initial)
  const [slugTouched, setSlugTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setDraft(initial)
    setSlugTouched(false)
    setConfirmDelete(false)
  }, [initial])

  const dirty = open && JSON.stringify(draft) !== JSON.stringify(initial)
  const set = <K extends keyof TagInput>(key: K, value: TagInput[K]) => setDraft(old => ({ ...old, [key]: value }))

  function updateName(value: string) {
    setDraft(old => ({
      ...old,
      name: value,
      slug: creating && !slugTouched ? slugifyTag(value) : old.slug,
    }))
  }

  async function save() {
    const cleanName = draft.name.trim()
    if (!cleanName || cleanName.length > TAG_LIMITS.name) {
      toast.error('Isi nama tag (maks. 40 karakter).')
      return
    }
    const cleanSlug = (creating ? draft.slug.trim().toLowerCase() : tag?.slug ?? '').trim()
    if (!TAG_SLUG.test(cleanSlug)) {
      toast.error('Kode tag hanya boleh huruf kecil, angka, dan tanda hubung.')
      return
    }
    setBusy(true)
    try {
      if (creating) {
        await request(ENDPOINT, 'POST', { ...draft, name: cleanName, slug: cleanSlug })
        toast.success(`Tag "${cleanName}" dibuat.`)
      } else if (tag) {
        await request(`${ENDPOINT}/${tag.slug}`, 'PUT', { name: cleanName, icon: draft.icon, sort: draft.sort, pinned: draft.pinned, technical: draft.technical })
        toast.success(`Tag "${cleanName}" disimpan.`)
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan tag.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!tag) return
    await request(`${ENDPOINT}/${tag.slug}`, 'DELETE')
    toast.success(`Tag "${tag.name}" dihapus.`)
    setConfirmDelete(false)
    onClose()
  }

  return <>
    <FormSheet open={open} onOpenChange={next => { if (!next) onClose() }}
      title={creating ? 'Tambah tag' : tag?.name ?? ''}
      description={creating ? 'Buat tag baru untuk mengelompokkan aplikasi.' : tag ? `Kode: ${tag.slug} · dipakai ${tag.appCount} aplikasi` : undefined}
      dirty={dirty} busy={busy} onSubmit={() => void save()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}
      footer={!creating && tag ? <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 />Hapus</Button> : undefined}>
      <div className="space-y-2">
        <Label htmlFor="tag-name">Nama tag</Label>
        <Input id="tag-name" value={draft.name} maxLength={TAG_LIMITS.name} placeholder="Misalnya: Usaha, Keuangan, Offline" onChange={event => updateName(event.target.value)} />
      </div>

      {creating ? <div className="space-y-2">
        <Label htmlFor="tag-slug">Kode (URL)</Label>
        <Input id="tag-slug" value={draft.slug} maxLength={TAG_LIMITS.slug} placeholder="usaha" onChange={event => { setSlugTouched(true); set('slug', event.target.value.toLowerCase()) }} />
        <p className="text-xs text-muted-foreground">Dipakai pada tautan filter <code>?tag={draft.slug || 'kode'}</code>. Tidak bisa diubah setelah dibuat.</p>
      </div> : tag && <div className="space-y-1">
        <Label>Kode (URL)</Label>
        <p className="text-sm text-muted-foreground"><code>?tag={tag.slug}</code></p>
      </div>}

      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="tag-pinned">Tampilkan sebagai filter</Label>
          <p id="tag-pinned-help" className="text-xs text-muted-foreground">Muncul sebagai tombol filter di halaman depan dan katalog selama dipakai minimal satu aplikasi.</p>
        </div>
        <Switch id="tag-pinned" aria-describedby="tag-pinned-help" checked={draft.pinned} onCheckedChange={checked => set('pinned', checked)} />
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="tag-technical">Kelompok teknis</Label>
          <p id="tag-technical-help" className="text-xs text-muted-foreground">Untuk aplikasi yang butuh pengetahuan teknis. Di halaman depan kelompok ini ada di akhir dan terlipat.</p>
        </div>
        <Switch id="tag-technical" aria-describedby="tag-technical-help" checked={draft.technical} onCheckedChange={checked => set('technical', checked)} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="tag-sort">Urutan</Label>
        <Input id="tag-sort" type="number" step={1} value={draft.sort} onChange={event => set('sort', Math.trunc(Number(event.target.value) || 0))} />
        <p className="text-xs text-muted-foreground">Angka lebih kecil tampil lebih dulu di daftar filter.</p>
      </div>

      <div className="space-y-2">
        <Label>Ikon <span className="font-normal text-muted-foreground">· {APP_ICONS[draft.icon].label}</span></Label>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-7" role="radiogroup" aria-label="Ikon tag">
          {(Object.keys(APP_ICONS) as AppIconKey[]).map(key => <button key={key} type="button" role="radio" aria-checked={draft.icon === key} aria-label={APP_ICONS[key].label} title={APP_ICONS[key].label}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl p-1 ring-offset-2 transition ${draft.icon === key ? 'ring-2 ring-primary' : 'opacity-70 hover:opacity-100'}`} onClick={() => set('icon', key)}>
            <AppIcon icon={key} className="size-9" />
          </button>)}
        </div>
      </div>
    </FormSheet>

    <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete}
      title={`Hapus tag "${tag?.name ?? ''}"?`}
      description={tag && tag.appCount > 0 ? `Tag ini dipakai oleh ${tag.appCount} aplikasi. Menghapusnya akan melepas tag dari aplikasi tersebut.` : 'Tag yang dihapus bisa dibuat lagi nanti.'}
      confirmLabel="Hapus tag" destructive onConfirm={remove} />
  </>
}

function TagsSkeleton() {
  return <div className="grid gap-3 sm:grid-cols-2">
    {Array.from({ length: 4 }, (_, index) => <div key={index} className="flex items-start gap-3 rounded-xl border bg-card p-4">
      <Skeleton className="size-10 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-3/4" />
      </div>
    </div>)}
  </div>
}

export default function Tags() {
  const { data, error } = useQuery<{ tags: AdminTag[] }>({ queryKey: [ENDPOINT] })
  const [editingSlug, setEditingSlug] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const tags = data?.tags ?? []
  const editing = tags.find(tag => tag.slug === editingSlug) ?? null
  const pinnedCount = useMemo(() => tags.filter(tag => tag.pinned).length, [tags])
  const unpinnedCount = tags.length - pinnedCount

  const filtered = useMemo(() => tags.filter(tag => {
    if (filter === 'pinned') return tag.pinned
    if (filter === 'unpinned') return !tag.pinned
    return true
  }), [tags, filter])

  return <div className="max-w-5xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Tag</h1>
        <p className="text-muted-foreground">Kelompokkan aplikasi secara fleksibel. Tag yang ditandai "Tampilkan sebagai filter" muncul sebagai tombol filter utama di halaman depan dan katalog.</p>
      </div>
      <Button type="button" onClick={() => { setEditingSlug(null); setCreating(true) }}><Plus />Tambah tag</Button>
    </header>

    {error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <TagsSkeleton />
      : !tags.length ? <Card><CardHeader><CardTitle>Belum ada tag</CardTitle><CardDescription>Buat tag pertama untuk mulai mengelompokkan aplikasi.</CardDescription></CardHeader></Card>
      : <>
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Button type="button" size="sm" variant={filter === 'all' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('all')}>Semua ({tags.length})</Button>
          <Button type="button" size="sm" variant={filter === 'pinned' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('pinned')}>Filter utama ({pinnedCount})</Button>
          <Button type="button" size="sm" variant={filter === 'unpinned' ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setFilter('unpinned')}>Tag biasa ({unpinnedCount})</Button>
        </div>

        {!filtered.length ? <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada tag di kelompok ini.</p>
          : <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map(tag => <button key={tag.slug} type="button" onClick={() => { setCreating(false); setEditingSlug(tag.slug) }} className="rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary">
              <span className="flex items-start gap-3">
                <AppIcon icon={tag.icon} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">{tag.name}</span>
                  <span className="block text-xs text-muted-foreground">{tag.slug} · {tag.appCount} aplikasi · urutan {tag.sort}{tag.technical ? ' · teknis' : ''}</span>
                </span>
                {tag.pinned ? <Badge>Filter utama</Badge> : <Badge variant="outline"><TagsIcon className="size-3" />Tag</Badge>}
              </span>
            </button>)}
          </div>}
      </>}

    <TagEditorSheet tag={editing} creating={creating} onClose={() => { setCreating(false); setEditingSlug(null) }} />
  </div>
}
