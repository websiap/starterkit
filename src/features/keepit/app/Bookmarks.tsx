/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Bookmark, ExternalLink, FileText, Image, Plus, Search, StickyNote, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { BookmarkDetail, BookmarkSummaries, BookmarkSummary } from '@/features/keepit/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer, useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'

const ENDPOINT = '/api/keepit/bookmarks'
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '')
const titleOf = ({ title, type }: BookmarkSummary) => title || (type === 'text' ? 'Catatan' : 'Berkas')

/** `/app/bookmarks`: what the user saved, newest first, or what a search finds (`?q=`). */
export default function Bookmarks() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [search, setSearch] = useState(q)
  const [removing, setRemoving] = useState<BookmarkSummary | null>(null)
  // Apart from `removing`, so the title stays in the dialog while it fades out.
  const [confirming, setConfirming] = useState(false)
  const view = useViewParam()

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== q) setParams(search.trim() ? { q: search.trim() } : {}, { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const endpoint = `${ENDPOINT}?q=${encodeURIComponent(q)}`
  const list = useInfiniteQuery({
    queryKey: [endpoint],
    queryFn: ({ pageParam }) => request<BookmarkSummaries>(pageParam ? `${endpoint}&cursor=${encodeURIComponent(pageParam)}` : endpoint),
    initialPageParam: '',
    getNextPageParam: (last: BookmarkSummaries) => last.next,
    // A new link is read within seconds.
    refetchInterval: ({ state }) => (state.data?.pages.some(page => page.bookmarks.some(bookmark => bookmark.status === 'pending')) ? 5000 : false),
  })
  // A bookmark that moved between two pages meanwhile counts once.
  const bookmarks = useMemo(() => [...new Map(list.data?.pages.flatMap(page => page.bookmarks).map(bookmark => [bookmark.id, bookmark])).values()], [list.data])

  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Bookmark" description="Semua yang Anda simpan, dari aplikasi maupun dari sini."
      actions={<Button variant="outline" asChild><Link to="/app/import"><Upload />Impor</Link></Button>} />
    <AddLink />
    <div className="relative" role="search">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input type="search" aria-label="Cari bookmark" placeholder="Cari kata, #tag, is:fav, url:…" className="pl-8" maxLength={1000} value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {list.error && <Alert variant="destructive" role="alert"><AlertDescription>{list.error.message}</AlertDescription></Alert>}
    {list.isPending && <div className="space-y-2" role="status" aria-label="Memuat bookmark"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>}
    {list.data && !bookmarks.length && (q
      ? <EmptyState icon={Search} title="Tidak ada yang cocok" description="Coba kata lain atau kurangi filternya." />
      : <EmptyState icon={Bookmark} title="Belum ada bookmark" description="Tempel sebuah tautan di atas, atau impor dari browser." />)}
    {bookmarks.length > 0 && <ul className="divide-y rounded-lg border">{bookmarks.map(bookmark =>
      <Row key={bookmark.id} bookmark={bookmark} onOpen={() => view.open(bookmark.id)} onSearch={setSearch} onRemove={() => { setRemoving(bookmark); setConfirming(true) }} />)}</ul>}
    {list.hasNextPage && <div className="text-center"><Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? 'Memuat…' : 'Muat lagi'}</Button></div>}
    <Note id={view.id} onClose={view.close} />
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive title={`Hapus “${removing ? titleOf(removing) : ''}”?`}
      description="Bookmark ini juga hilang dari aplikasi, dan tidak bisa dikembalikan." confirmLabel="Hapus" onConfirm={async () => {
        await request(`${ENDPOINT}/${removing!.id}`, 'DELETE')
        toast.success('Bookmark dihapus.')
      }} />
  </div>
}

function AddLink() {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      // "situs.com" is what people type.
      const address = /^[a-z][a-z\d+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
      const { alreadyExists } = await request<{ alreadyExists: boolean }>(ENDPOINT, 'POST', { url: address })
      toast.success(alreadyExists ? 'Tautan ini sudah ada. Sekarang tampil paling atas.' : 'Tautan disimpan.')
      setUrl('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Tautan gagal disimpan.')
    } finally { setBusy(false) }
  }
  return <form onSubmit={add} className="space-y-2">
    <div className="flex gap-2">
      <Input aria-label="Alamat tautan" aria-invalid={!!error} inputMode="url" autoComplete="off" required placeholder="https://…" value={url} onChange={event => setUrl(event.target.value)} />
      <Button type="submit" className="shrink-0" disabled={busy}><Plus />Simpan</Button>
    </div>
    <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
  </form>
}

function Row({ bookmark, onOpen, onSearch, onRemove }: { bookmark: BookmarkSummary; onOpen: () => void; onSearch: (text: string) => void; onRemove: () => void }) {
  const { type, url, assetId, pdf, text, tags, status } = bookmark
  const Icon = type === 'text' ? StickyNote : type === 'link' ? ExternalLink : pdf ? FileText : Image
  const title = <><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{titleOf(bookmark)}</span></>
  const className = 'flex items-start gap-2 text-left font-medium hover:underline'
  return <li className="flex items-start gap-3 p-4">
    <div className="min-w-0 flex-1 space-y-1">
      {type === 'text' ? <button type="button" className={className} onClick={onOpen}>{title}</button>
        : <a className={className} href={type === 'link' ? url! : `/api/keepit/assets/${assetId}`} target="_blank" rel="noreferrer">{title}</a>}
      {text && <p className="line-clamp-2 break-words text-sm text-muted-foreground">{text}</p>}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {type === 'link' && <span className="break-all">{hostOf(url!)}</span>}
        <span>{date.format(new Date(bookmark.createdAt))}</span>
        {bookmark.favourited && <Badge variant="secondary">Favorit</Badge>}
        {bookmark.archived && <Badge variant="secondary">Arsip</Badge>}
        {status === 'pending' && <span role="status">Sedang dibaca…</span>}
        {status === 'failure' && <span>Halaman tidak bisa dibaca</span>}
        {tags.map(tag => <button key={tag} type="button" onClick={() => onSearch(`tag:"${tag}"`)} className="max-w-full truncate hover:text-foreground hover:underline">#{tag}</button>)}
      </div>
    </div>
    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Hapus ${titleOf(bookmark)}`} onClick={onRemove}><Trash2 /></Button>
  </li>
}

/** A note in full (`?view=`). */
function Note({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, error, isPending, refetch } = useQuery<BookmarkDetail>({ queryKey: [`${ENDPOINT}/${id}`], enabled: id !== null })
  return <DetailDrawer open={id !== null} onOpenChange={open => { if (!open) onClose() }} loading={isPending} error={error?.message} onRetry={() => void refetch()}
    title={data ? titleOf(data) : ''} subtitle={data && date.format(new Date(data.createdAt))}>
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{data?.text}</p>
    {data?.note && <div className="mt-6 space-y-1 border-t pt-4 text-sm"><p className="font-medium">Catatan Anda</p><p className="whitespace-pre-wrap break-words text-muted-foreground">{data.note}</p></div>}
  </DetailDrawer>
}
