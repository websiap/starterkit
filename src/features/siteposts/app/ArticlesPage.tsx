/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, FileText, PenLine, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ago, formatBytes, selectClass } from '@/features/sites/app/format'
import { ARTICLE_LIMITS, articleState, type ArticleList, type ArticleState, type ArticleSummary, type PublicationStatus } from '@/features/siteposts/article'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, type Workspace } from '@/ui/shared'

// SPEC section 15: every article written here, with where it was sent.

export const titleOf = (article: Pick<ArticleSummary, 'title'>) => article.title || 'Tanpa judul'
export const imageUrl = (id: number, sha256: string) => `/api/articles/${id}/image?v=${sha256.slice(0, 16)}`
const STATES: Record<ArticleState, { label: string; variant: 'secondary' | 'warning' | 'success' }> = {
  draft: { label: 'Draf', variant: 'secondary' }, sending: { label: 'Sedang dikirim', variant: 'secondary' },
  attention: { label: 'Perlu dicek', variant: 'warning' }, sent: { label: 'Terkirim', variant: 'success' },
}

/** "2 terkirim, 1 gagal · Zaduna, Toko Batik, dan 1 lainnya". */
function where({ publications }: ArticleSummary) {
  if (!publications.length) return 'Belum dikirim'
  const count = (...statuses: PublicationStatus[]) => publications.filter(p => statuses.includes(p.status)).length
  const parts = ([[count('sent'), 'terkirim'], [count('failed'), 'gagal'], [count('unknown'), 'belum pasti'], [count('queued', 'running'), 'menunggu']] as const).filter(([n]) => n)
  const names = publications.map(p => p.site_name)
  return `${parts.map(([n, label]) => `${n} ${label}`).join(', ')} · ${names.length > 2 ? `${names.slice(0, 2).join(', ')}, dan ${names.length - 2} lainnya` : names.join(', ')}`
}

export default function ArticlesPage() {
  const { user } = useOutletContext<Workspace>()
  const navigate = useNavigate()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<ArticleList>({ queryKey: ['/api/articles'], enabled: admin })
  const [search, setSearch] = useState('')
  const [state, setState] = useState<ArticleState | ''>('')
  const [removing, setRemoving] = useState<ArticleSummary | null>(null)
  const [busy, setBusy] = useState(false)

  if (!admin) return <EmptyState icon={PenLine} title="Tulisan" description="Hanya admin yang menulis dan mengirim tulisan." />

  /** A new draft, empty or a copy, opened at once. */
  async function open(path: string, message?: string) {
    setBusy(true)
    try {
      const { id } = await request<{ id: number }>(path, 'POST', {})
      if (message) toast.success(message)
      void navigate(`/app/articles/${id}`)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.') } finally { setBusy(false) }
  }

  const words = search.trim().toLowerCase()
  const rows = data?.articles.filter(article => (!state || articleState(article.publications) === state) && (!words || titleOf(article).toLowerCase().includes(words))) ?? []
  const write = <Button disabled={busy} onClick={() => void open('/api/articles')}><PenLine />Tulis</Button>
  return <div className="space-y-6">
    <PageHeader title="Tulisan" description="Tulis sekali di sini, lalu kirim ke satu atau beberapa situs sebagai pos baru." actions={!!data?.articles.length && write} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat tulisan…</p>}
    {data?.articles.length === 0 && <EmptyState icon={PenLine} title="Belum ada tulisan" description="Tulis artikel, beri gambar unggulan, lalu pilih situs yang menerimanya." action={write} />}
    {!!data?.articles.length && <>
      <div className="flex flex-wrap gap-2">
        <Input type="search" className="sm:w-64" placeholder="Cari judul" aria-label="Cari judul" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select className={selectClass} aria-label="Status" value={state} onChange={(event) => setState(event.target.value as ArticleState | '')}>
          <option value="">Semua status</option>
          {Object.entries(STATES).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {rows.length ? <div className="divide-y rounded-xl border bg-card">{rows.map(article => {
        const { label, variant } = STATES[articleState(article.publications)]
        return <div key={article.id} className="flex items-center gap-2 p-3">
          <Link to={`/app/articles/${article.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
            <span className="hidden h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground sm:flex">
              {article.image && !article.image.missing ? <img src={imageUrl(article.id, article.image.sha256)} alt="" loading="lazy" className="size-full object-cover" /> : <FileText className="size-4" />}
            </span>
            <span className="min-w-0 flex-1 space-y-1">
              <span className={`line-clamp-2 text-sm font-medium break-words group-hover:text-primary sm:line-clamp-1 ${article.title ? '' : 'text-muted-foreground italic'}`}>{titleOf(article)}</span>
              <span className="block truncate text-xs text-muted-foreground">{where(article)}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant={variant}>{label}</Badge>Diubah {ago(article.updated_at)}</span>
            </span>
          </Link>
          <Button variant="ghost" size="icon" className="size-9" disabled={busy} aria-label={`Duplikat ${titleOf(article)}`} title="Duplikat" onClick={() => void open(`/api/articles/${article.id}/duplicate`, 'Salinan dibuat sebagai draf baru.')}><Copy /></Button>
          <Button variant="ghost" size="icon" className="size-9" aria-label={`Hapus ${titleOf(article)}`} title="Hapus" onClick={() => setRemoving(article)}><Trash2 /></Button>
        </div>
      })}</div> : <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Tidak ada tulisan yang cocok.</p>}
      <p className="text-xs text-muted-foreground">Ruang gambar terpakai {formatBytes(data.image_bytes)} dari {formatBytes(ARTICLE_LIMITS.images)}.</p>
    </>}
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title="Hapus tulisan ini?"
      description={`"${removing ? titleOf(removing) : ''}": teks, gambar, dan hasil kirimnya dihapus dari sini.${removing?.publications.some(p => p.status !== 'failed') ? ' Pos yang sudah terkirim tetap ada di situsnya.' : ''}`}
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/articles/${removing.id}`, 'DELETE')
        toast.success('Tulisan dihapus.')
      }} />
  </div>
}
