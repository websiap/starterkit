/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { GitFork, Network, Search, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import type { Memory, Relation } from '@/features/memokit/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Input } from '@/ui/components/input'
import { PageHeader, EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { t } from '@/locale'

type GraphData = { edges: { id: number; from_id: number; to_id: number; relation: Relation; from_content: string; to_content: string }[]; orphans: Memory[] }
const labels: Record<Relation, string> = { supersedes: 'Menggantikan', contradicts: 'Bertentangan', references: 'Merujuk', similar_to: 'Serupa' }
export default function Graph() {
  const [data, setData] = useState<GraphData>({ edges: [], orphans: [] })
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [removing, setRemoving] = useState<GraphData['edges'][number] | null>(null)
  async function load() { try { setData(await request<GraphData>('/api/memokit/edges')) } catch (error) { toast.error(error instanceof Error ? error.message : t('Graf gagal dimuat.')) } finally { setLoading(false) } }
  useEffect(() => { void load() }, [])
  async function remove(id: number) { try { await request(`/api/memokit/edges/${id}`, 'DELETE'); setData((current) => ({ ...current, edges: current.edges.filter((edge) => edge.id !== id) })); toast.success(t('Relasi dihapus.')) } catch (error) { toast.error(error instanceof Error ? error.message : t('Permintaan gagal.')) } }
  const edges = data.edges.filter((edge) => `${edge.from_content} ${edge.to_content} ${edge.relation}`.toLowerCase().includes(filter.toLowerCase()))
  return <div className="mx-auto w-full max-w-6xl space-y-6"><PageHeader title={t('Graf & relasi')} description={t('Jelajahi hubungan antar memori, fakta yang bertentangan, dan kandidat yang belum terhubung.')} actions={<Badge variant="secondary" className="gap-1"><GitFork className="size-3.5" />{data.edges.length} {t('relasi')}</Badge>} />
    <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input className="pl-9" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t('Cari dalam relasi…')} aria-label={t('Cari relasi')} /></div>
    {loading ? <p className="text-sm text-muted-foreground">{t('Memuat graf…')}</p> : <>
      <section className="space-y-3"><div className="flex items-baseline justify-between"><h2 className="font-semibold">{t('Semua relasi')}</h2><span className="text-xs text-muted-foreground">{edges.length} {t('ditampilkan')}</span></div>{edges.length ? <div className="grid gap-3 lg:grid-cols-2">{edges.map((edge) => <Card key={edge.id}><CardContent className="grid min-w-0 grid-cols-[1fr_auto_1fr_auto] items-center gap-2 p-4"><Link to={`/app?view=${edge.from_id}`} className="min-w-0 break-words text-sm hover:text-primary">#{edge.from_id} · {edge.from_content}</Link><div className="flex flex-col items-center gap-1 text-primary"><Network className="size-4"/><Badge variant="secondary" className="max-w-24 justify-center text-center text-[10px]">{labels[edge.relation]}</Badge></div><Link to={`/app?view=${edge.to_id}`} className="min-w-0 break-words text-sm hover:text-primary">#{edge.to_id} · {edge.to_content}</Link><Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => setRemoving(edge)}><Unlink className="size-4"/>Hapus relasi</Button></CardContent></Card>)}</div> : <EmptyState icon={Network} title={filter ? t('Relasi tidak ditemukan.') : t('Belum ada relasi.')} description={t('Tambahkan relasi dari panel detail memori untuk mulai menghubungkan pengetahuan.')} />}</section>
      <section className="space-y-3"><div className="flex items-baseline justify-between"><h2 className="font-semibold">{t('Kandidat tanpa relasi')}</h2><Badge variant="outline">{data.orphans.length}</Badge></div>{data.orphans.length ? <div className="grid gap-2 sm:grid-cols-2">{data.orphans.map((memory) => <Card key={memory.id}><CardContent className="flex min-w-0 items-start justify-between gap-3 p-4"><p className="min-w-0 break-words text-sm">{memory.content}</p><Link to={`/app?view=${memory.id}`} className="shrink-0 text-sm text-primary underline">{t('Tinjau')}</Link></CardContent></Card>)}</div> : <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">{t('Tidak ada kandidat memori tanpa relasi.')}</p>}</section>
    </>}<ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive title="Hapus relasi ini?"
      description={removing && <>#{removing.from_id} {labels[removing.relation].toLowerCase()} #{removing.to_id}. Kedua memori tetap ada; hanya hubungannya yang dihapus.</>}
      confirmLabel="Hapus relasi" onConfirm={() => removing && remove(removing.id)} />
  </div>
}
