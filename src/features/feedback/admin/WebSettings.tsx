/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, ExternalLink, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { WEB_LIMITS, type Product, type WebPage, type WebPageStatus, type WebSite } from '@/features/feedback/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RequestError, queryClient, request } from '@/ui/shared'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const day = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })
/** While a crawl runs, the lists refresh this often. */
const REFRESH_MS = 3000

const STATUS: Record<WebPageStatus, { label: string; variant: 'success' | 'outline' | 'warning' | 'destructive' }> = {
  done: { label: 'Dibaca', variant: 'success' },
  queued: { label: 'Antre', variant: 'outline' },
  skipped: { label: 'Dilewati', variant: 'outline' },
  failed: { label: 'Gagal', variant: 'destructive' },
}

/** What a site's crawl is doing or last did, in one line. */
function progressLine(site: WebSite): string {
  const { done, skipped, failed, queued } = site.progress
  if (site.status === 'crawling') {
    const read = done + skipped + failed
    return read + queued === 0 ? 'Memulai…' : `Membaca ${read} dari ${read + queued} halaman…`
  }
  const extra = [skipped && `${skipped} dilewati`, failed && `${failed} gagal`].filter(Boolean).join(', ')
  return `${site.page_count} halaman dibaca${extra ? ` (${extra})` : ''}${site.crawled_at ? `, ${time.format(new Date(site.crawled_at))}` : ''}`
}

/**
 * The product's "Sumber website" section: websites the AI reads beside the help articles. Each is read in the
 * background (at most 200 pages, within robots.txt) and again every week; the lists refresh while a crawl runs.
 */
export function WebSettings({ product }: { product: Product }) {
  const key = `/api/admin/feedback/web?productId=${product.id}`
  const { data: sites, error } = useQuery<WebSite[]>({
    queryKey: [key],
    refetchInterval: query => query.state.data?.some(site => site.status === 'crawling') ? REFRESH_MS : false,
  })
  const [url, setUrl] = useState('')
  const [urlError, setUrlError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<WebSite | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: [key] })
  const full = (sites?.length ?? 0) >= WEB_LIMITS.sites

  async function add(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setUrlError(null)
    try {
      await request('/api/admin/feedback/web', 'POST', { productId: product.id, url })
      setUrl('')
      await refresh()
      toast.success('Situs ditambahkan. Halamannya sedang dibaca.')
    } catch (failure) {
      setUrlError((failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> }).errors?.url : undefined)
        ?? (failure instanceof Error ? failure.message : 'Gagal menambahkan situs.'))
    } finally { setBusy(false) }
  }

  async function recrawl(site: WebSite) {
    try {
      await request(`/api/admin/feedback/web/${site.id}/crawl`, 'POST', { productId: product.id })
      await refresh()
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal memulai.') }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Sumber website</CardTitle>
      <CardDescription>
        Situs yang dibaca asisten AI selain artikel bantuan, misalnya situs produk atau dokumentasi. Halamannya hanya dipakai AI dan
        tidak tampil di portal. Setiap situs dibaca paling banyak {WEB_LIMITS.pages} halaman, mengikuti robots.txt, dan dibaca ulang setiap minggu.
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {error && <p role="alert" className="text-destructive">{error.message}</p>}
      {!sites && !error && <p role="status" className="text-sm text-muted-foreground">Memuat situs…</p>}
      {sites?.length === 0 && <p className="text-sm text-muted-foreground">Belum ada situs. Asisten menjawab dari artikel bantuan saja.</p>}
      <ul className="space-y-2">
        {sites?.map(site => <SiteItem key={site.id} product={product} site={site} onRecrawl={() => void recrawl(site)} onRemove={() => setRemoving(site)} />)}
      </ul>
      {!full && <form onSubmit={add} className="space-y-1.5" noValidate>
        <Label htmlFor="fb-web-url">Tambah situs</Label>
        <div className="flex gap-2">
          <Input id="fb-web-url" type="url" inputMode="url" placeholder="https://bantuan.contoh.com" value={url} maxLength={WEB_LIMITS.url}
            onChange={event => setUrl(event.target.value)} aria-invalid={Boolean(urlError)} aria-describedby={urlError ? 'fb-web-url-error' : undefined} />
          <Button type="submit" disabled={busy || !url.trim()}><Plus />{busy ? 'Menambahkan…' : 'Tambah'}</Button>
        </div>
        {urlError && <p id="fb-web-url-error" className="text-sm text-destructive">{urlError}</p>}
        <p className="text-xs text-muted-foreground">Hanya halaman di alamat (host) yang sama yang dibaca, mulai dari alamat ini dan sitemap situs.</p>
      </form>}
      {full && <p className="text-sm text-muted-foreground">Paling banyak {WEB_LIMITS.sites} situs per produk.</p>}
      <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title={`Hapus ${removing?.host ?? 'situs'}?`}
        description="Halaman yang sudah dibaca dari situs ini ikut dihapus, dan asisten tidak memakainya lagi."
        onConfirm={async () => { await request(`/api/admin/feedback/web/${removing!.id}?productId=${product.id}`, 'DELETE'); await refresh(); toast.success('Situs dihapus.') }} />
    </CardContent>
  </Card>
}

function SiteItem({ product, site, onRecrawl, onRemove }: { product: Product; site: WebSite; onRecrawl: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  const crawling = site.status === 'crawling'
  return <li className="rounded-lg border">
    <div className="flex flex-wrap items-start gap-2 p-3">
      <div className="min-w-0 flex-1 basis-64 space-y-0.5 text-sm">
        <a href={site.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 font-medium underline-offset-2 hover:underline">
          <span className="truncate">{site.url}</span><ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
        </a>
        <p className="text-muted-foreground" role={crawling ? 'status' : undefined}>{progressLine(site)}</p>
        {site.error && !crawling && <p className="text-destructive">{site.error}</p>}
        {!crawling && site.next_crawl_at && <p className="text-xs text-muted-foreground">Dibaca ulang otomatis {day.format(new Date(site.next_crawl_at))}.</p>}
      </div>
      <Button variant="outline" size="sm" onClick={onRecrawl} disabled={crawling}><RotateCcw />Baca ulang</Button>
      <Button variant="ghost" size="icon" aria-label={`Hapus ${site.host}`} onClick={onRemove}><Trash2 /></Button>
    </div>
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
      className="flex w-full items-center gap-1 border-t px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/50">
      {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}Halaman
    </button>
    {open && <PageList product={product} site={site} />}
  </li>
}

function PageList({ product, site }: { product: Product; site: WebSite }) {
  const { data: pages, error } = useQuery<WebPage[]>({
    queryKey: [`/api/admin/feedback/web/${site.id}?productId=${product.id}`],
    refetchInterval: site.status === 'crawling' ? REFRESH_MS : false,
  })
  if (error) return <p role="alert" className="px-3 pb-3 text-sm text-destructive">{error.message}</p>
  if (!pages) return <p role="status" className="px-3 pb-3 text-sm text-muted-foreground">Memuat halaman…</p>
  if (!pages.length) return <p className="px-3 pb-3 text-sm text-muted-foreground">Belum ada halaman.</p>
  return <ul className="max-h-96 divide-y overflow-y-auto border-t text-sm">
    {pages.map(page => <li key={page.id} className="flex items-start gap-2 px-3 py-2">
      <Badge variant={STATUS[page.status].variant} className="mt-0.5 shrink-0">{STATUS[page.status].label}</Badge>
      <div className="min-w-0 flex-1">
        <a href={page.url} target="_blank" rel="noreferrer" className="block truncate underline-offset-2 hover:underline">{page.title || page.url}</a>
        {page.title && <p className="truncate text-xs text-muted-foreground">{page.url}</p>}
        {page.error && <p className="text-xs text-muted-foreground">{page.error}</p>}
      </div>
    </li>)}
  </ul>
}
