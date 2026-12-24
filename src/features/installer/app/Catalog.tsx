/** @jsxImportSource react */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, CircleAlert, RefreshCw, Search } from 'lucide-react'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { R2_NOTICE, releaseSize, type Catalog, type MyInstallations, type Offer, type PublicTag } from '../contract'
import { AppIcon, AppIconSvg } from './AppIcon'
import type { Wanted } from './Connect'

function Screenshot({ app }: { app: Offer }) {
  const [failed, setFailed] = useState(false)
  return app.screenshot && !failed
    ? <img className="aspect-[16/10] w-full rounded-lg border object-cover" src={app.screenshot} loading="lazy" alt={`Tampilan ${app.title}`} onError={() => setFailed(true)} />
    : null
}

export function Requirements({ app }: { app: Offer }) {
  return <>
    {app.r2Buckets.length > 0 && <span className="block text-sm">{R2_NOTICE}</span>}
    {!!app.vectorize?.length && <span className="block text-sm">Pencariannya memakai indeks yang juga disimpan di akun Cloudflare Anda.</span>}
    {!app.worker.freePlan && <span className="block text-sm">Ukurannya melebihi batas paket gratis Cloudflare, jadi perlu paket berbayar.</span>}
  </>
}

export function AppCatalog({ onInstall }: { onInstall: (wanted: Wanted, offer: Offer) => void }) {
  const [params, setParams] = useSearchParams()
  const app = params.get('app') ?? ''
  const worker = params.get('worker') ?? ''
  const account = params.get('account') || undefined
  const catalog = useQuery<Catalog>({ queryKey: ['/api/releases'] })
  const releases = catalog.data?.releases ?? []
  const published = releases.find(entry => entry.usecase === app)
  // Only the member's own installations can supply a hidden offer. Never add it to the list.
  const mine = useQuery<MyInstallations>({ queryKey: ['/api/installations'], enabled: !!app && !published && !!worker })
  const existing = (mine.data?.installations ?? []).filter(item => item.usecase === app && item.worker_name === worker && (!account || item.account_id === account))
  const selected = published ?? (existing.length ? mine.data?.offers[app] : undefined)
  const target = account ?? (!published && existing.length === 1 ? existing[0].account_id : undefined)
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const allTags = catalog.data?.tags ?? []
  const tagMap = new Map(allTags.map(tag => [tag.slug, tag]))
  const usedTags = allTags.filter(tag => releases.some(entry => entry.tags.includes(tag.slug)))
  const pinnedTags = usedTags.filter(tag => tag.pinned)
  const activeTag = selectedTag ? usedTags.find(tag => tag.slug === selectedTag) ?? null : null
  const chipTags = activeTag && !activeTag.pinned ? [...pinnedTags, activeTag] : pinnedTags
  const needle = search.trim().toLowerCase()
  const filtered = releases.filter(entry => (!activeTag || entry.tags.includes(activeTag.slug)) && (!needle ||
    [entry.title, entry.usecase, entry.description, ...entry.tags.map(slug => tagMap.get(slug)?.name), ...entry.tags]
      .some(text => text?.toLowerCase().includes(needle))))
  const tagsOf = (entry: Offer): PublicTag[] => usedTags.filter(tag => entry.tags.includes(tag.slug))
  const selectedTags = selected ? tagsOf(selected) : []
  const retry = () => {
    if (catalog.isError) void catalog.refetch()
    if (app && mine.isError) void mine.refetch()
  }
  const failed = catalog.isError || (!!worker && mine.isError)
  function close() {
    const next = new URLSearchParams(params)
    for (const key of ['app', 'worker', 'account']) next.delete(key)
    setParams(next, { replace: true })
  }

  return <div className="max-w-5xl space-y-5">
    <header className="space-y-1.5">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Jelajahi aplikasi</h1>
      <p className="text-muted-foreground">Pilih aplikasi untuk melihat fitur dan persyaratannya. Hubungkan Cloudflare saat Anda siap memasang.</p>
    </header>
    {catalog.isError ? <>
      <Alert variant="destructive"><CircleAlert /><AlertDescription>Daftar aplikasi gagal dimuat.</AlertDescription></Alert>
      <Button variant="outline" disabled={catalog.isFetching} onClick={retry}><RefreshCw />Coba lagi</Button>
    </> : catalog.isPending ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[1, 2, 3].map(id => <Skeleton key={id} className="h-48 rounded-xl" />)}
    </div> : !releases.length ? <p className="text-muted-foreground">Belum ada aplikasi yang bisa dipasang.</p> : <>
      {(releases.length >= 4 || search) && <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari aplikasi atau tag…" aria-label="Cari aplikasi atau tag" className="pl-9" />
      </div>}
      {(pinnedTags.length > 1 || activeTag) && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={activeTag === null ? 'default' : 'outline'} aria-pressed={activeTag === null} className="rounded-full" onClick={() => setSelectedTag(null)}>Semua</Button>
        {chipTags.map(tag => <Button key={tag.slug} size="sm" variant={activeTag?.slug === tag.slug ? 'default' : 'outline'} aria-pressed={activeTag?.slug === tag.slug} className="rounded-full" onClick={() => setSelectedTag(tag.slug)}>
          <AppIconSvg icon={tag.icon} className="size-3.5" />{tag.name}
        </Button>)}
      </div>}
      {!filtered.length ? <div className="text-center text-sm text-muted-foreground">
        <p>Tidak ada aplikasi yang cocok.</p>
        <Button variant="link" onClick={() => { setSelectedTag(null); setSearch('') }}>Hapus filter</Button>
      </div> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map(entry => {
          const entryTags = tagsOf(entry)
          return <button key={entry.usecase} type="button" aria-haspopup="dialog" onClick={() => {
            const next = new URLSearchParams(params)
            next.set('app', entry.usecase)
            setParams(next)
          }} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left wrap-anywhere transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring">
            <Screenshot app={entry} />
            <span className="flex items-center gap-3"><AppIcon icon={entry.icon} /><span>
              <span className="block font-semibold">{entry.title}</span>
              {entryTags.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{entryTags.map(tag => <Badge key={tag.slug} variant="secondary" className="font-normal">{tag.name}</Badge>)}</span>}
            </span></span>
            {entry.description && <span className="text-sm text-muted-foreground">{entry.description}</span>}
            {(entry.r2Buckets.length > 0 || !entry.worker.freePlan) && <span className="text-sm">{entry.worker.freePlan ? 'Perlu metode pembayaran di Cloudflare' : 'Perlu paket berbayar Cloudflare'}</span>}
            <span className="mt-auto flex w-full items-center justify-between pt-1 text-sm font-medium text-primary">Lihat detail<ChevronRight className="size-4" /></span>
          </button>
        })}
      </div>}
    </>}
    <DetailDrawer open={!!app} onOpenChange={open => { if (!open) close() }} title={selected?.title ?? 'Detail aplikasi'}
      loading={!!app && !selected && (catalog.isPending || (!!worker && mine.isPending))}
      error={!selected && failed ? 'Detail aplikasi gagal dimuat.' : undefined}
      onRetry={failed ? retry : undefined}>
      {!selected && <div className="space-y-3">
        <p role="status">Aplikasi ini tidak tersedia.</p>
        <Button variant="outline" onClick={close}>Kembali ke katalog</Button>
      </div>}
      {selected && <div className="space-y-5 wrap-anywhere">
        <Screenshot key={selected.usecase} app={selected} />
        <div className="flex items-center gap-3"><AppIcon icon={selected.icon} />
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Versi {selected.version}</p>
            {selectedTags.length > 0 && <div className="flex flex-wrap gap-1.5">
              {selectedTags.map(tag => <Button key={tag.slug} type="button" size="xs" variant={activeTag?.slug === tag.slug ? 'default' : 'secondary'} className="rounded-full"
                onClick={() => { setSelectedTag(tag.slug); close() }}>
                <AppIconSvg icon={tag.icon} className="size-3" />{tag.name}
              </Button>)}
            </div>}
          </div>
        </div>
        {selected.description && <p className="whitespace-pre-line">{selected.description}</p>}
        <div className="space-y-2 rounded-lg bg-muted/50 p-4">
          <h2 className="font-medium">Yang Anda perlukan</h2>
          <p className="text-sm">Akun Cloudflare, tempat aplikasi berjalan dan datanya disimpan. Belum punya? Langkah berikutnya menunjukkan cara membuatnya.</p>
          <Requirements app={selected} />
        </div>
        {selected.notes && <div className="space-y-1"><h2 className="font-medium">Yang baru</h2><p className="text-sm whitespace-pre-line text-muted-foreground">{selected.notes}</p></div>}
        <p className="text-xs text-muted-foreground">{releaseSize(selected)}</p>
        <div className="flex flex-wrap gap-2">
          <Button className="h-auto min-h-11 w-full whitespace-normal sm:w-auto" onClick={() => onInstall({ app, worker, account: target }, selected)}>Pasang {selected.title}</Button>
          <Button variant="ghost" onClick={close}>Kembali ke katalog</Button>
        </div>
      </div>}
    </DetailDrawer>
  </div>
}
