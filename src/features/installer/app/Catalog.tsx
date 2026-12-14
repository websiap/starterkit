/** @jsxImportSource react */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, CircleAlert, RefreshCw, Search } from 'lucide-react'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { APP_CATEGORIES, R2_NOTICE, releaseSize, type AppCategory, type Catalog, type MyInstallations, type Offer } from '../contract'
import { AppIcon } from './AppIcon'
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
    {!!app.vectorize?.length && <span className="block text-sm">Pencarian di aplikasi ini memerlukan izin untuk mengelola indeks Cloudflare Vectorize.</span>}
    {!app.worker.freePlan && <span className="block text-sm">Ukuran aplikasi ini melebihi batas paket gratis Workers.</span>}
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
  const [category, setCategory] = useState<AppCategory | null>(null)
  const [search, setSearch] = useState('')
  const categories = (Object.keys(APP_CATEGORIES) as AppCategory[]).filter(key => releases.some(entry => entry.category === key))
  const needle = search.trim().toLowerCase()
  const filtered = releases.filter(entry => (!category || entry.category === category) && (!needle ||
    [entry.title, entry.usecase, entry.description].some(text => text?.toLowerCase().includes(needle))))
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
        <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari aplikasi…" aria-label="Cari aplikasi" className="pl-9" />
      </div>}
      {(categories.length > 1 || category) && <div className="flex flex-wrap gap-2">
        {[null, ...categories].map(key => <Button key={key ?? 'all'} size="sm" variant={category === key ? 'default' : 'outline'} aria-pressed={category === key} className="rounded-full" onClick={() => setCategory(key)}>{key ? APP_CATEGORIES[key] : 'Semua'}</Button>)}
      </div>}
      {!filtered.length ? <div className="text-center text-sm text-muted-foreground">
        <p>Tidak ada aplikasi yang cocok.</p>
        <Button variant="link" onClick={() => { setCategory(null); setSearch('') }}>Hapus filter</Button>
      </div> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map(entry => <button key={entry.usecase} type="button" aria-haspopup="dialog" onClick={() => {
          const next = new URLSearchParams(params)
          next.set('app', entry.usecase)
          setParams(next)
        }} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left wrap-anywhere transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring">
          <Screenshot app={entry} />
          <span className="flex items-center gap-3"><AppIcon icon={entry.icon} /><span>
            <span className="block font-semibold">{entry.title}</span>
            {entry.category && <span className="block text-xs text-muted-foreground">{APP_CATEGORIES[entry.category]}</span>}
          </span></span>
          {entry.description && <span className="text-sm text-muted-foreground">{entry.description}</span>}
          <Requirements app={entry} />
          <span className="mt-auto flex w-full items-center justify-between pt-1 text-sm font-medium text-primary">Lihat detail<ChevronRight className="size-4" /></span>
        </button>)}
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
          <p className="text-sm text-muted-foreground">{selected.category && `${APP_CATEGORIES[selected.category]} · `}Versi {selected.version}</p>
        </div>
        {selected.description && <p className="whitespace-pre-line">{selected.description}</p>}
        <div className="space-y-2 rounded-lg bg-muted/50 p-4">
          <h2 className="font-medium">Yang Anda perlukan</h2>
          <p className="text-sm">Akun Cloudflare untuk menjalankan aplikasi dan menyimpan datanya. Anda bisa membuat akun saat melanjutkan.</p>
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
