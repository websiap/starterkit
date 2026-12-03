/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { MessageSquarePlus, Search, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { POST_SORTS, STATUS_LABELS, type Board, type PostPage, type PostSort, type PostStatus, type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request, type Workspace } from '@/ui/shared'
import { STATUS_CLASSES } from '../portal/format'
import { BoardManager } from './BoardManager'
import { useCurrentProduct } from './current-product'
import { NewStaffPost } from './NewStaffPost'
import { PostSheet } from './PostSheet'

export const SORT_LABELS: Record<PostSort, string> = { votes: 'Suara terbanyak', newest: 'Terbaru', trending: 'Sedang ramai' }
export const SOURCE_LABELS = { portal: 'Portal', widget: 'Widget', agent: 'Asisten', staff: 'Tim', mcp: 'MCP' } as const

export const StatusBadge = ({ status }: { status: PostStatus }) =>
  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLASSES[status]}`}>{STATUS_LABELS[status]}</span>

const selectClass = 'h-9 rounded-md border bg-background px-2 text-sm'

/** `/app/masukan`: the chosen product's posts, filters in the URL, bulk status or board, and the post sheet. */
export default function Posts() {
  const { product } = useCurrentProduct()
  if (product === undefined) return <p role="status">Memuat…</p>
  if (product === null) return <EmptyState title="Belum ada produk" description="Masukan muncul di sini setelah ada produk." />
  return <PostsOf key={product.id} product={product} />
}

function PostsOf({ product }: { product: ProductSummary }) {
  const { user } = useOutletContext<Workspace>()
  const [params, setParams] = useSearchParams()
  const filters = { board: params.get('board') ?? '', status: params.get('status') ?? '', sort: (params.get('sort') ?? 'votes') as PostSort, q: params.get('q') ?? '' }
  const [search, setSearch] = useState(filters.q)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState(false)
  const view = useViewParam()

  const set = (key: string, value: string) => setParams(current => {
    const next = new URLSearchParams(current)
    if (value) next.set(key, value); else next.delete(key)
    return next
  }, { replace: key === 'q' })
  useEffect(() => {
    const timer = setTimeout(() => { if (search !== filters.q) set('q', search) }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const boards = useQuery<Board[]>({ queryKey: [`/api/feedback/boards?productId=${product.id}`] })
  const query = new URLSearchParams({ productId: String(product.id), sort: filters.sort })
  if (filters.board) query.set('board', filters.board)
  if (filters.status) query.set('status', filters.status)
  if (filters.q) query.set('q', filters.q)
  const endpoint = `/api/feedback/posts?${query}`
  const list = useInfiniteQuery({
    queryKey: [endpoint],
    queryFn: ({ pageParam }) => request<PostPage>(pageParam ? `${endpoint}&cursor=${pageParam}` : endpoint),
    initialPageParam: '',
    getNextPageParam: (last: PostPage) => last.next,
  })
  const posts = useMemo(() => list.data?.pages.flatMap(page => page.posts) ?? [], [list.data])
  const boardName = new Map(boards.data?.map(board => [board.id, board.name]))
  useEffect(() => setSelected(new Set()), [endpoint])

  async function bulk(change: { status?: string; boardId?: number }) {
    try {
      const { updated } = await request<{ updated: number }>('/api/feedback/posts/bulk', 'PUT', { productId: product.id, ids: [...selected], ...change })
      toast.success(`${updated} masukan diperbarui.`)
      setSelected(new Set())
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memperbarui.') }
  }

  const allSelected = posts.length > 0 && posts.every(post => selected.has(post.id))
  const toggle = (id: number) => setSelected(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })

  return <div className="space-y-5">
    <PageHeader title="Masukan" description={<>Masukan {product.name} dari portal, widget, dan tim. <a className="underline underline-offset-2" href={`/p/${product.slug}`} target="_blank" rel="noreferrer">Buka portal</a></>}
      actions={<>
        {user.role === 'admin' && <Button variant="outline" onClick={() => setManaging(true)}><Settings2 />Kelola papan</Button>}
        <Button onClick={() => setCreating(true)}><MessageSquarePlus />Masukan baru</Button>
      </>} />

    <div className="flex flex-wrap items-center gap-2" role="search">
      <div className="relative min-w-48 flex-1 sm:max-w-72">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input aria-label="Cari masukan" placeholder="Cari judul atau isi…" className="pl-8" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <select aria-label="Papan" className={selectClass} value={filters.board} onChange={event => set('board', event.target.value)}>
        <option value="">Semua papan</option>
        {boards.data?.map(board => <option key={board.id} value={board.id}>{board.name}{board.is_public ? '' : ' (privat)'}</option>)}
      </select>
      <select aria-label="Status" className={selectClass} value={filters.status} onChange={event => set('status', event.target.value)}>
        <option value="">Semua status</option>
        {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="Urutan" className={selectClass} value={filters.sort} onChange={event => set('sort', event.target.value === 'votes' ? '' : event.target.value)}>
        {POST_SORTS.map(sort => <option key={sort} value={sort}>{SORT_LABELS[sort]}</option>)}
      </select>
    </div>

    {selected.size > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2 text-sm" role="region" aria-label="Aksi untuk masukan terpilih">
      <span className="px-2 font-medium">{selected.size} dipilih</span>
      <select aria-label="Ubah status yang dipilih" className={selectClass} value="" onChange={event => event.target.value && void bulk({ status: event.target.value })}>
        <option value="">Ubah status…</option>
        {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="Pindahkan yang dipilih ke papan" className={selectClass} value="" onChange={event => event.target.value && void bulk({ boardId: Number(event.target.value) })}>
        <option value="">Pindah papan…</option>
        {boards.data?.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}
      </select>
      <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Batal pilih</Button>
    </div>}

    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="w-10"><Checkbox aria-label="Pilih semua" checked={allSelected} onCheckedChange={() => setSelected(allSelected ? new Set() : new Set(posts.map(post => post.id)))} /></TableHead>
          <TableHead>Judul</TableHead><TableHead>Papan</TableHead><TableHead>Status</TableHead>
          <TableHead className="text-right">Suara</TableHead><TableHead className="text-right">Komentar</TableHead><TableHead>Sumber</TableHead><TableHead>Dibuat</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {list.isPending && <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground">Memuat…</TableCell></TableRow>}
          {list.error && <TableRow><TableCell colSpan={8} className="h-24 text-center text-destructive">{list.error.message}</TableCell></TableRow>}
          {list.data && posts.length === 0 && <TableRow><TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
            {filters.q || filters.status || filters.board ? 'Tidak ada masukan yang cocok.' : 'Belum ada masukan. Bagikan portalnya ke pengguna.'}</TableCell></TableRow>}
          {posts.map(post => <TableRow key={post.id} data-state={selected.has(post.id) ? 'selected' : undefined}>
            <TableCell><Checkbox aria-label={`Pilih ${post.title}`} checked={selected.has(post.id)} onCheckedChange={() => toggle(post.id)} /></TableCell>
            <TableCell className="max-w-96"><button type="button" className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline" onClick={() => view.open(post.id)}>
              {post.pinned && <span className="mr-1.5 text-xs text-muted-foreground">Disematkan ·</span>}{post.title}</button></TableCell>
            <TableCell className="text-muted-foreground">{boardName.get(post.board_id) ?? '—'}</TableCell>
            <TableCell><StatusBadge status={post.status} /></TableCell>
            <TableCell className="text-right tabular-nums">{post.vote_count}</TableCell>
            <TableCell className="text-right tabular-nums">{post.comment_count}</TableCell>
            <TableCell className="text-muted-foreground">{SOURCE_LABELS[post.source]}</TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">{date.format(new Date(post.created_at))}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
    {list.hasNextPage && <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? 'Memuat…' : 'Muat lebih banyak'}</Button>}

    <PostSheet product={product} boards={boards.data ?? []} id={view.id === null ? null : Number(view.id)} onClose={view.close} onOpen={view.open}
      ids={posts.map(post => post.id)} />
    <NewStaffPost open={creating} onOpenChange={setCreating} product={product} boards={boards.data ?? []} onCreated={id => view.open(id)} />
    {user.role === 'admin' && <BoardManager open={managing} onOpenChange={setManaging} product={product} boards={boards.data ?? []} />}
  </div>
}
