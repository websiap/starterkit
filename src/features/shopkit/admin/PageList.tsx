/** @jsxImportSource react */
// Tampilan > Halaman Tambahan (`/admin/design/page`): the store's own pages, in the order of the footer's links.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, ExternalLink, FileText, Loader2, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { PAGE_VISIBILITY_LABELS, type PageSummary } from '@/features/shopkit/page'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { DESIGN_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/pages'

export default function PageList() {
  const { data, error } = useQuery<PageSummary[]>({ queryKey: [API] })
  const client = useQueryClient()
  const [deleting, setDeleting] = useState<PageSummary | null>(null)
  const [busy, setBusy] = useState(false)

  async function move(from: number, to: number) {
    const ids = data!.map((p) => p.id)
    ids.splice(to, 0, ...ids.splice(from, 1))
    setBusy(true)
    try { client.setQueryData([API], await request<PageSummary[]>(`${API}/order`, 'POST', { ids })) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengubah urutan.') } finally { setBusy(false) }
  }

  const add = <Button asChild><Link to="/admin/design/page/new"><Plus />Tambah Halaman</Link></Button>
  return <div className="space-y-6">
    <PageHeader title="Halaman Tambahan" description="Halaman informasi toko, misalnya Tentang Kami atau Kebijakan Retur. Urutan di sini adalah urutan link di footer toko." actions={add} />
    <SectionNav links={DESIGN_LINKS} label="Tampilan" />
    {error ? <EmptyState title="Gagal memuat halaman" description={error.message} />
      : !data ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.length === 0 ? <EmptyState icon={FileText} title="Belum ada halaman" description="Tersedia contoh isi untuk Tentang Kami, Cara Order, dan Kebijakan Retur." action={add} />
      : <ul className="divide-y rounded-xl border bg-card">{data.map((p, i) => <li key={p.id} className="flex items-center gap-2 p-3">
        <div className="flex shrink-0 flex-col">
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Naikkan ${p.title}`} disabled={busy || i === 0} onClick={() => void move(i, i - 1)}><ChevronUp /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Turunkan ${p.title}`} disabled={busy || i === data.length - 1} onClick={() => void move(i, i + 1)}><ChevronDown /></Button>
        </div>
        <div className="min-w-0 flex-1">
          <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/design/page/edit/${p.id}`}>{p.title}</Link>
          <p className="truncate text-xs text-muted-foreground">/halaman/{p.slug}</p>
        </div>
        {p.visibility !== 'public' && <Badge variant="outline">{PAGE_VISIBILITY_LABELS[p.visibility]}</Badge>}
        {p.visibility !== 'hidden' && <Button asChild variant="ghost" size="icon" aria-label={`Lihat ${p.title} di toko`}><a href={`/halaman/${p.slug}`} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>}
        <Button type="button" variant="ghost" size="icon" aria-label={`Hapus ${p.title}`} onClick={() => setDeleting(p)}><Trash2 /></Button>
      </li>)}</ul>}
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.title ?? 'halaman'}?`}
      description="Isi dan gambarnya ikut terhapus, dan link ke halaman ini tidak berlaku lagi." confirmLabel="Hapus" destructive onConfirm={async () => {
        await request(`${API}/${deleting!.id}`, 'DELETE')
        toast.success('Halaman dihapus.')
        await client.invalidateQueries({ queryKey: [API] })
      }} />
  </div>
}
