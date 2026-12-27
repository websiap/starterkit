/** @jsxImportSource react */
import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Globe, Plus, RefreshCw, Trash2, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { FormSheet } from '@/ui/FormSheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, type Workspace } from '@/ui/shared'
import type { KbDoc, SemanticStatus } from '../contract'

interface KbListResponse {
  docs: KbDoc[]
  semantic: SemanticStatus
}

const SOURCE_LABEL: Record<KbDoc['source_type'], string> = {
  manual: 'Manual',
  web: 'Web',
  flywheel: 'Perbaikan AI',
}

export default function KbPage() {
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'kb'],
    queryFn: () => request<KbListResponse>('/api/sapabot/kb'),
  })

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<KbDoc | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)

  const [crawlOpen, setCrawlOpen] = useState(false)
  const [crawlUrl, setCrawlUrl] = useState('')
  const [crawling, setCrawling] = useState(false)

  const [reindexing, setReindexing] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<KbDoc | null>(null)

  const dirty = editing
    ? title !== editing.title || content !== editing.content
    : Boolean(title.trim() || content.trim())

  function openNew() {
    setEditing(null)
    setTitle('')
    setContent('')
    setSheetOpen(true)
  }

  function openEdit(doc: KbDoc) {
    setEditing(doc)
    setTitle(doc.title)
    setContent(doc.content)
    setSheetOpen(true)
  }

  async function saveDoc() {
    if (!title.trim() || !content.trim()) {
      toast.error('Judul dan isi dokumen wajib diisi.')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await request(`/api/sapabot/kb/${editing.id}`, 'PUT', { title, content })
        toast.success('Dokumen diperbarui.')
      } else {
        await request('/api/sapabot/kb', 'POST', { title, content })
        toast.success('Dokumen ditambahkan.')
      }
      setSheetOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan dokumen.')
    } finally {
      setSaving(false)
    }
  }

  async function importUrl() {
    if (!crawlUrl.trim()) {
      toast.error('Masukkan URL halaman web terlebih dahulu.')
      return
    }
    setCrawling(true)
    try {
      await request('/api/sapabot/kb/crawl', 'POST', { url: crawlUrl.trim() })
      toast.success('Halaman web berhasil diimpor ke Basis Pengetahuan.')
      setCrawlUrl('')
      setCrawlOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengimpor URL.')
    } finally {
      setCrawling(false)
    }
  }

  const semantic = data?.semantic
  const waiting = semantic ? semantic.totalChunks - semantic.indexedChunks : 0

  /** `full`: sends everything again, for an index that lost what it had. */
  async function runReindex(full = false) {
    setReindexing(true)
    try {
      const { semantic: { totalChunks, indexedChunks } } = await request<{ semantic: SemanticStatus }>('/api/sapabot/kb/reindex', 'POST', { full })
      const left = totalChunks - indexedChunks
      if (left > 0) toast.warning(`${indexedChunks} dari ${totalChunks} potongan sudah siap. Tekan "Sinkronkan" lagi untuk sisanya.`)
      else toast.success('Semua dokumen sudah dikirim. Pencarian makna memakainya dalam beberapa menit.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sinkronisasi gagal.')
    } finally {
      setReindexing(false)
    }
  }

  const docs = data?.docs ?? []

  async function toggleSemantic() {
    if (!semantic) return
    try {
      await request('/api/admin/settings/sapabot', 'PUT', {
        changes: { 'sapabot.semanticSearch': !semantic.enabled },
      })
      if (semantic.enabled) toast.success('Pencarian makna dimatikan. Bot mencari dengan kata kunci.')
      else await runReindex()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah pencarian makna.')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Basis Pengetahuan"
        description="FAQ, kebijakan toko, dan panduan yang dipakai SapaBot saat menjawab pelanggan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setCrawlOpen(true)}>
              <Globe className="mr-1.5 h-4 w-4" />
              Impor dari Web
            </Button>
            <Button size="sm" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              Tambah Dokumen
            </Button>
          </div>
        }
      />

      {semantic && (
        <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Pencarian makna</span>
              {semantic.enabled ? (
                <Badge variant={waiting > 0 ? 'warning' : 'success'}>{semantic.indexedChunks} dari {semantic.totalChunks} potongan siap</Badge>
              ) : (
                <Badge variant="secondary">Mati</Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isOwner && (
                <Button variant="outline" size="sm" onClick={toggleSemantic} disabled={reindexing}>
                  {semantic.enabled ? 'Matikan' : 'Nyalakan'}
                </Button>
              )}
              {isOwner && semantic.enabled && (
                <Button variant="outline" size="sm" onClick={() => runReindex(waiting === 0)} disabled={reindexing}>
                  <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${reindexing ? 'animate-spin' : ''}`} />
                  {reindexing ? 'Menyinkronkan…' : waiting > 0 ? 'Sinkronkan' : 'Bangun ulang'}
                </Button>
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Bot selalu mencari dengan kata kunci. Dengan pencarian makna, bot juga menemukan jawaban saat kata pelanggan berbeda atau salah
            ketik. Ini memakai jatah Workers AI dan Vectorize di akun Cloudflare {isOwner ? 'Anda' : 'Pemilik'}. Kalau jatahnya habis, bot tetap
            mencari dengan kata kunci.{semantic.enabled && ' Dokumen yang baru disimpan ikut terbaca dalam beberapa menit.'}{!isOwner && ' Hanya Pemilik yang bisa mengaturnya.'}
          </p>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat dokumen…</div>
      ) : docs.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="Belum ada dokumen"
          description="Tambahkan FAQ, kebijakan pengiriman, atau impor halaman website bisnis Anda agar SapaBot bisa menjawab dengan akurat."
          action={
            <Button size="sm" onClick={openNew}>
              <Plus className="mr-1.5 h-4 w-4" />
              Tambah Dokumen Pertama
            </Button>
          }
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {docs.map(doc => (
            <div key={doc.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(doc)}
                    className="text-left font-medium hover:underline"
                  >
                    {doc.title}
                  </button>
                  <Badge variant="secondary">{SOURCE_LABEL[doc.source_type]}</Badge>
                  <span className="text-xs text-muted-foreground">{doc.chunk_count ?? 0} potongan</span>
                </div>
                <p className="line-clamp-2 text-sm text-muted-foreground">{doc.content}</p>
                {doc.source_url && (
                  <p className="truncate text-xs text-muted-foreground">{doc.source_url}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="icon" onClick={() => openEdit(doc)} aria-label="Edit dokumen">
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDeleteTarget(doc)}
                  aria-label="Hapus dokumen"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={editing ? 'Edit Dokumen' : 'Tambah Dokumen'}
        description="Gunakan judul bab (# atau ##) agar potongan informasi lebih rapi saat dicari bot."
        dirty={dirty}
        busy={saving}
        onSubmit={saveDoc}
        wide
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="kb-title">Judul</label>
            <input
              id="kb-title"
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Contoh: Kebijakan Pengiriman & Retur"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="kb-content">Isi dokumen</label>
            <textarea
              id="kb-content"
              rows={14}
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder="Tulis informasi lengkap di sini…"
              className="w-full rounded-md border bg-background px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
      </FormSheet>

      <FormSheet
        open={crawlOpen}
        onOpenChange={setCrawlOpen}
        title="Impor Halaman Web"
        description="Ambil teks utama dari halaman website (FAQ, Tentang Kami, Layanan) ke Basis Pengetahuan."
        dirty={Boolean(crawlUrl.trim())}
        busy={crawling}
        onSubmit={importUrl}
        submitLabel="Impor"
      >
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="kb-crawl-url">URL Halaman</label>
          <input
            id="kb-crawl-url"
            type="url"
            value={crawlUrl}
            onChange={e => setCrawlUrl(e.target.value)}
            placeholder="https://tokoanda.com/faq"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
      </FormSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null) }}
        title="Hapus dokumen ini?"
        description={deleteTarget ? `Dokumen "${deleteTarget.title}" akan dihapus dari Basis Pengetahuan.` : ''}
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return
          await request(`/api/sapabot/kb/${deleteTarget.id}`, 'DELETE')
          toast.success('Dokumen dihapus.')
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
