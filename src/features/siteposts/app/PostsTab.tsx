/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, ChevronDown, FilePenLine, FileX, FolderPlus, Pencil, Search, Send, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { postsSupported, type Site, type Snapshot } from '@/features/sites/contract'
import { selectClass } from '@/features/sites/app/format'
import { OldConnector } from '@/features/sites/app/OldConnector'
import { openAdmin } from '@/features/sites/app/openAdmin'
import { useDebounced } from '@/features/sites/app/useDebounced'
import {
  POST_LIMITS, POST_MESSAGES, POST_STATUSES, POST_TYPES, wallTime,
  type Post, type PostChange, type PostList, type PostResult, type PostStatus, type PostTerm, type PostType,
} from '@/features/siteposts/contract'
import { LOCALE } from '@/locale'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions, type RowAction } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CategoryPicker } from './CategoryPicker'
import { AddCategoryDialog, EditPostDialog, PUBLISH_WARNING, ScheduleDialog } from './PostDialogs'

// SPEC section 14: the site page's Pos & halaman tab. Posts are read from the site while the tab is open and never kept in the
// dashboard; each change is a call the person waits for, and the site decides whether it may be made.

const FRESH_MS = 30_000
const STATUS_VARIANT: Record<PostStatus, 'success' | 'secondary' | 'outline' | 'warning'> = {
  publish: 'success', future: 'secondary', draft: 'outline', pending: 'warning', private: 'secondary', trash: 'outline',
}
const nameOf = (post: Post) => post.title || 'Tanpa judul'
type Body<T = PostChange> = T extends PostChange ? Omit<T, 'items'> : never

/** An action asked about before it is done, for one post or for the ones ticked. */
type Asking = { posts: Post[]; body: Body; title: string; description: string; label: string; destructive?: boolean }
type Open = { kind: 'edit' | 'schedule'; post: Post } | { kind: 'category'; posts: Post[] }

/** What is asked for each quick action. `what` names the posts: a title, or how many. */
function question(posts: Post[], action: 'publish' | 'draft' | 'trash' | 'restore' | 'delete'): Asking {
  const what = posts.length === 1 ? `"${nameOf(posts[0])}"` : `${posts.length} pos`
  switch (action) {
    case 'publish': return { posts, body: { op: 'edit', status: 'publish' }, title: `Terbitkan ${what}?`, label: 'Terbitkan', description: PUBLISH_WARNING }
    case 'draft': return { posts, body: { op: 'edit', status: 'draft' }, title: `Jadikan ${what} draf?`, label: 'Jadikan draf', description: 'Pengunjung tidak bisa lagi membukanya sampai diterbitkan lagi.' }
    case 'trash': return { posts, body: { op: 'trash' }, title: `Pindahkan ${what} ke sampah?`, label: 'Pindahkan ke sampah', description: 'Pengunjung tidak bisa lagi membukanya. Bisa dikembalikan dari filter Sampah, sebagai draf.' }
    case 'restore': return { posts, body: { op: 'restore' }, title: `Kembalikan ${what}?`, label: 'Kembalikan', description: 'Kembali sebagai draf dengan slug dan komentarnya, apa pun statusnya sebelum dibuang.' }
    case 'delete': return { posts, body: { op: 'delete' }, title: `Hapus ${what} permanen?`, label: 'Hapus permanen', destructive: true, description: 'Isi, revisi, dan komentarnya ikut terhapus dari situs. Tindakan ini tidak bisa dibatalkan.' }
  }
}

export function PostsTab({ site, snapshot }: { site: Site; snapshot: Snapshot | null }) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [type, setType] = useState<PostType | ''>('')
  const [status, setStatus] = useState<PostStatus | ''>('')
  const [category, setCategory] = useState<PostTerm | null>(null)
  const [page, setPage] = useState(1)
  const [ticked, setTicked] = useState<number[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [refused, setRefused] = useState<PostResult[] | null>(null)
  const search = useDebounced(text.trim(), 400)
  const ready = !!snapshot && postsSupported(snapshot) && site.status === 'connected' && !!site.login_user
  const query = new URLSearchParams({ page: String(page) })
  if (search) query.set('search', search)
  if (type) query.set('type', type)
  if (status) query.set('status', status)
  if (category) query.set('category', String(category.id))
  const { data, error, isFetching, isPlaceholderData, refetch } = useQuery<PostList>({
    queryKey: [`/api/sites/${site.id}/posts?${query}`], enabled: ready, staleTime: FRESH_MS, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
  })
  // A page empties when its posts are trashed: go back to one that may still have some.
  useEffect(() => { if (data && !isPlaceholderData && !data.posts.length && page > 1) setPage(page - 1) }, [data, isPlaceholderData, page])

  if (!snapshot) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Belum pernah disinkronkan.</p>
  if (!postsSupported(snapshot)) return <OldConnector site={site} snapshot={snapshot} what="mengelola pos dan halaman" />
  if (site.status !== 'connected') return <p className="text-sm text-muted-foreground">Daftar pos diambil langsung dari situs, jadi situs harus terhubung dan tidak dijeda.</p>
  if (!site.login_user) return <p className="text-sm text-muted-foreground">Pilih pengguna untuk WP Admin dulu di tab Ringkasan. Pos dibaca dan diubah sebagai pengguna itu.</p>

  /** Another filter or page: what was ticked is out of sight. */
  function show(change: () => void, keepPage = false) {
    change()
    setTicked([])
    if (!keepPage) setPage(1)
  }

  async function change(posts: Post[], body: Body) {
    try {
      return (await request<{ results: PostResult[] }>(`/api/sites/${site.id}/posts`, 'POST', { ...body, items: posts.map(({ id, rev, title }) => ({ id, rev, title })) })).results
    } catch (error) {
      // The site may have done it without its answer arriving: what is on screen may be old.
      void queryClient.invalidateQueries()
      throw error
    }
  }
  /** One post, from its own dialog: a refusal is shown there. */
  async function changeOne(post: Post, body: Body, message: string) {
    const [result] = await change([post], body)
    if (!result.ok) throw new Error(result.error)
    const slug = result.slug_taken && result.post ? ` Slug itu sudah dipakai, jadi WordPress memakai ${result.post.slug}.` : ''
    toast.success(`${message}${slug}`, { description: POST_MESSAGES.cache })
  }
  /** Several posts: the ones not done stay ticked, and each says why. */
  async function changeMany(posts: Post[], body: Body, message: string) {
    if (posts.length === 1) {
      await changeOne(posts[0], body, `${message}: ${nameOf(posts[0])}.`)
      return setTicked([])
    }
    const results = await change(posts, body)
    const failed = results.filter(result => !result.ok)
    setTicked(failed.map(result => result.id))
    if (failed.length) setRefused(results)
    else toast.success(`${message}: ${results.length} pos.`, { description: POST_MESSAGES.cache })
  }

  function actions(post: Post): { actions: RowAction[]; danger: RowAction[] } {
    const ask = (action: Parameters<typeof question>[1]) => () => setAsking(question([post], action))
    const trash = post.status === 'trash'
    return {
      actions: [
        { label: 'Edit di WordPress', icon: FilePenLine, hidden: trash, onSelect: () => void openAdmin(site, post.id) },
        { label: 'Ubah', icon: Pencil, hidden: trash, onSelect: () => setOpen({ kind: 'edit', post }) },
        { label: post.status === 'future' ? 'Terbitkan sekarang' : 'Terbitkan', icon: Send, hidden: trash || post.status === 'publish', onSelect: ask('publish') },
        { label: post.status === 'future' ? 'Ubah jadwal' : 'Jadwalkan', icon: CalendarClock, hidden: !['draft', 'pending', 'future'].includes(post.status), onSelect: () => setOpen({ kind: 'schedule', post }) },
        { label: 'Kembalikan', icon: Undo2, hidden: !trash, onSelect: ask('restore') },
      ],
      danger: [
        { label: 'Pindahkan ke sampah', icon: Trash2, hidden: trash, onSelect: ask('trash') },
        { label: 'Hapus permanen', icon: Trash2, hidden: !trash, onSelect: ask('delete') },
      ],
    }
  }

  const posts = data?.posts ?? []
  const chosen = posts.filter(post => ticked.includes(post.id))
  const counted = (key: PostStatus) => data ? (type ? [type] : Object.keys(POST_TYPES) as PostType[]).reduce((sum, name) => sum + data.counts[name][key], 0) : null

  function listing() {
    if (error && !data) return <div className="space-y-3 rounded-xl border bg-card p-6 text-center text-sm">
      <p className="text-muted-foreground">{error.message}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
    </div>
    if (!data) return <div className="space-y-2 rounded-xl border bg-card p-3">{[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-14 w-full" />)}</div>
    if (!posts.length) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{status === 'trash' && !search ? 'Tempat sampah kosong.' : 'Tidak ada pos atau halaman yang cocok.'}</p>
    return <div className={`divide-y rounded-xl border bg-card ${isPlaceholderData ? 'pointer-events-none opacity-60' : ''}`} aria-busy={isFetching}>
      {posts.map(post => <div key={post.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 p-3 text-sm">
        <Checkbox className="mt-0.5" aria-label={`Pilih ${nameOf(post)}`} checked={ticked.includes(post.id)}
          onCheckedChange={(on) => setTicked(on === true ? [...ticked, post.id] : ticked.filter(id => id !== post.id))} />
        <div className="min-w-0 space-y-1">
          <div className="break-words font-medium">{post.link ? <a href={post.link} target="_blank" rel="noreferrer" className="hover:underline">{nameOf(post)}</a> : nameOf(post)}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={STATUS_VARIANT[post.status]}>{POST_STATUSES[post.status]}</Badge>
            {post.late && <Badge variant="warning">Jadwal terlewat</Badge>}
            {post.editing && <Badge variant="warning" className="max-w-full whitespace-normal">Sedang diedit {post.editing}</Badge>}
            {post.sticky && <Badge variant="outline">Disematkan</Badge>}
            {post.password && <Badge variant="outline">Kata sandi</Badge>}
          </div>
          <div className="break-words text-xs text-muted-foreground">{[POST_TYPES[post.type], wallTime(post.date, LOCALE), post.author].filter(Boolean).join(' · ')}</div>
          {(post.categories.length > 0 || post.tags.length > 0) && <div className="break-words text-xs text-muted-foreground">
            {[post.categories.length > 0 && `Kategori: ${post.categories.map(term => term.name).join(', ')}`, post.tags.length > 0 && `Tag: ${post.tags.join(', ')}`].filter(Boolean).join(' · ')}
          </div>}
          {post.late && <Button size="sm" variant="outline" onClick={() => setAsking(question([post], 'publish'))}><Send />Terbitkan sekarang</Button>}
        </div>
        <RowActions label={`Aksi untuk ${nameOf(post)}`} {...actions(post)} />
      </div>)}
    </div>
  }

  const bulk = (action: Parameters<typeof question>[1]) => () => setAsking(question(chosen, action))
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={text} maxLength={POST_LIMITS.search} className="pl-9" placeholder="Cari judul…" aria-label="Cari judul" autoComplete="off" onChange={(event) => show(() => setText(event.target.value))} />
      </div>
      <select className={selectClass} aria-label="Filter jenis" value={type} onChange={(event) => show(() => { setType(event.target.value as PostType | ''); if (event.target.value === 'page') setCategory(null) })}>
        <option value="">Pos dan halaman</option>
        {Object.entries(POST_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select className={selectClass} aria-label="Filter status" value={status} onChange={(event) => show(() => setStatus(event.target.value as PostStatus | ''))}>
        <option value="">Semua status</option>
        {(Object.keys(POST_STATUSES) as PostStatus[]).map(key => <option key={key} value={key}>{POST_STATUSES[key]}{counted(key) !== null && ` (${counted(key)})`}</option>)}
      </select>
      {type !== 'page' && <Popover>
        <PopoverTrigger asChild><Button variant="outline" className="max-w-56 font-normal"><span className="truncate">{category?.name ?? 'Semua kategori'}</span><ChevronDown /></Button></PopoverTrigger>
        <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
          <CategoryPicker siteId={site.id} chosen={category ? [category] : []} onToggle={(term, on) => show(() => setCategory(on ? term : null))} />
        </PopoverContent>
      </Popover>}
    </div>

    {status === 'trash' && data && <p className="text-sm text-muted-foreground">{data.trash_days ? `WordPress menghapus isi tempat sampah sendiri setelah ${data.trash_days} hari.` : 'Situs ini tidak memakai tempat sampah.'}</p>}
    {posts.length > 0 && <div className="flex min-h-9 flex-wrap items-center gap-2 text-sm">
      <label className="flex cursor-pointer items-center gap-2 pr-2 pl-3">
        <Checkbox checked={chosen.length === posts.length ? true : chosen.length ? 'indeterminate' : false} disabled={isPlaceholderData} onCheckedChange={(on) => setTicked(on === true ? posts.map(post => post.id) : [])} />
        {chosen.length ? `${chosen.length} dipilih` : 'Pilih semua di halaman ini'}
      </label>
      {chosen.length > 0 && !isPlaceholderData && (status === 'trash' ? <>
        <Button size="sm" variant="outline" onClick={bulk('restore')}><Undo2 />Kembalikan</Button>
        <Button size="sm" variant="outline" className="text-destructive" onClick={bulk('delete')}><Trash2 />Hapus permanen</Button>
      </> : <>
        <Button size="sm" variant="outline" onClick={bulk('publish')}><Send />Terbitkan</Button>
        <Button size="sm" variant="outline" onClick={bulk('draft')}><FileX />Jadikan draf</Button>
        {chosen.every(post => post.type === 'post') && <Button size="sm" variant="outline" onClick={() => setOpen({ kind: 'category', posts: chosen })}><FolderPlus />Tambah kategori</Button>}
        <Button size="sm" variant="outline" className="text-destructive" onClick={bulk('trash')}><Trash2 />Pindahkan ke sampah</Button>
      </>)}
    </div>}

    {error && data && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {listing()}
    {data && (page > 1 || data.next) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">Halaman {page}</span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1 || isFetching} onClick={() => show(() => setPage(page - 1), true)}>Sebelumnya</Button>
        <Button size="sm" variant="outline" disabled={!data.next || page >= POST_LIMITS.pages || isFetching} onClick={() => show(() => setPage(page + 1), true)}>Berikutnya</Button>
      </div>
    </div>}
    {data?.next && page >= POST_LIMITS.pages && <p className="text-sm text-muted-foreground">{POST_MESSAGES.tooManyResults}</p>}
    {data && <p className="text-xs text-muted-foreground">Waktu memakai jam situs ({data.timezone}). Setelah perubahan: {POST_MESSAGES.cache.charAt(0).toLowerCase()}{POST_MESSAGES.cache.slice(1)}</p>}

    <ConfirmDialog open={!!asking} onOpenChange={(value) => { if (!value) setAsking(null) }} title={asking?.title} description={asking?.description}
      confirmLabel={asking?.label} destructive={asking?.destructive} onConfirm={() => changeMany(asking!.posts, asking!.body, DONE[asking!.label] ?? 'Selesai')} />
    {open?.kind === 'edit' && <EditPostDialog site={site} post={open.post} onClose={() => setOpen(null)}
      onSave={async (edit) => { await changeOne(open.post, { op: 'edit', ...edit }, `${POST_TYPES[open.post.type]} disimpan.`); setOpen(null) }} />}
    {open?.kind === 'schedule' && data && <ScheduleDialog post={open.post} clock={data} onClose={() => setOpen(null)}
      onSave={async (at) => { await changeOne(open.post, { op: 'schedule', at }, `Dijadwalkan ${wallTime(at, LOCALE)}, jam situs.`); setOpen(null) }} />}
    {open?.kind === 'category' && <AddCategoryDialog site={site} count={open.posts.length} onClose={() => setOpen(null)}
      onSave={async (id) => { await changeMany(open.posts, { op: 'add_category', category: id }, 'Kategori ditambahkan'); setOpen(null) }} />}
    {refused && <ResultsDialog results={refused} onClose={() => setRefused(null)} />}
  </div>
}

/** What is said once a quick action is done, by its button. */
const DONE: Record<string, string> = {
  Terbitkan: 'Diterbitkan', 'Jadikan draf': 'Dijadikan draf', 'Pindahkan ke sampah': 'Dipindahkan ke sampah', Kembalikan: 'Dikembalikan sebagai draf', 'Hapus permanen': 'Dihapus permanen',
}

/** Several posts, some of them refused: each with its outcome. */
function ResultsDialog({ results, onClose }: { results: PostResult[]; onClose: () => void }) {
  const failed = results.filter(result => !result.ok).length
  return <Dialog open onOpenChange={(value) => { if (!value) onClose() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{failed} dari {results.length} pos belum berubah</DialogTitle>
        <DialogDescription>Yang belum berubah tetap terpilih di daftar.</DialogDescription>
      </DialogHeader>
      <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border text-sm">
        {results.map(result => <li key={result.id} className="p-3">
          <div className="break-words font-medium">{result.title || `#${result.id}`}</div>
          <div className={result.ok ? 'text-muted-foreground' : 'text-destructive'}>{result.ok ? 'Selesai.' : result.error}</div>
        </li>)}
      </ul>
      <DialogFooter><Button onClick={onClose}>Tutup</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
