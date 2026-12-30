/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CalendarClock,
  Eye,
  FileText,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  UploadCloud,
} from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import type {
  LibraryPayload,
  LibraryScope,
  PageDetail,
  PageRevision,
  PagesListPayload,
} from '@/features/alurkerja/contract'
import { richFromText, type RichDoc } from '@/features/alurkerja/richtext'
import { CommentsPanel } from './CommentsPanel'
import { RichEditor, RichView } from './RichText'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'

function formatDate(ms: number | null): string {
  if (ms === null) return '–'
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms))
}

export default function Pages() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const [scope, setScope] = useState<LibraryScope>('org')
  const [editing, setEditing] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  // New page sheet
  const [newSheetOpen, setNewSheetOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newReviewDays, setNewReviewDays] = useState('90')
  const [creating, setCreating] = useState(false)

  // Editor state
  const [editTitle, setEditTitle] = useState('')
  const [editFolderId, setEditFolderId] = useState<number | null>(null)
  const [editReviewDays, setEditReviewDays] = useState('')
  const [editDoc, setEditDoc] = useState<RichDoc>({ type: 'doc', content: [] })
  const [editNote, setEditNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)

  const listUrl = `/api/alurkerja/pages?scope=${scope}`
  const { data: listData, isLoading: listLoading, error: listErr } = useQuery<PagesListPayload>({ queryKey: [listUrl] })
  const { data: libData } = useQuery<LibraryPayload>({ queryKey: [`/api/alurkerja/library?scope=${scope}`] })

  const activeId = id ? Number(id) : listData?.pages[0]?.id ?? null
  const detailUrl = activeId ? `/api/alurkerja/pages/${activeId}` : ''
  const { data: activePage, isLoading: detailLoading } = useQuery<PageDetail>({
    queryKey: [detailUrl],
    enabled: Boolean(activeId),
  })
  const { data: revisions } = useQuery<PageRevision[]>({
    queryKey: [activeId ? `/api/alurkerja/pages/${activeId}/revisions` : ''],
    enabled: Boolean(activeId && historyOpen),
  })

  useEffect(() => {
    if (!activePage) return
    setEditTitle(activePage.title)
    setEditFolderId(activePage.folderId)
    setEditReviewDays(activePage.reviewCycleDays ? String(activePage.reviewCycleDays) : '')
    setEditDoc(activePage.content)
    setEditNote('')
  }, [activePage?.id, activePage?.currentVersionNo, activePage?.updatedAt])

  const canManage = scope === 'private' ? listData?.orgRole !== 'guest' : Boolean(listData?.canCreateOrg)

  const editDirty = Boolean(
    editing
      && activePage
      && (editTitle !== activePage.title
        || editFolderId !== activePage.folderId
        || editReviewDays !== (activePage.reviewCycleDays ? String(activePage.reviewCycleDays) : '')
        || editNote.trim().length > 0
        || JSON.stringify(editDoc) !== JSON.stringify(activePage.content)),
  )
  const bypassUnsaved = useUnsaved(editDirty, saving)

  function resetEditFields() {
    if (!activePage) return
    setEditTitle(activePage.title)
    setEditFolderId(activePage.folderId)
    setEditReviewDays(activePage.reviewCycleDays ? String(activePage.reviewCycleDays) : '')
    setEditDoc(activePage.content)
    setEditNote('')
  }

  function confirmDiscardEdit(): boolean {
    if (!editDirty) return true
    return window.confirm('Perubahan belum disimpan. Abaikan perubahan?')
  }

  async function createPage() {
    setCreating(true)
    try {
      const created = await request<PageDetail>('/api/alurkerja/pages', 'POST', {
        title: newTitle.trim(),
        scope,
        folderId: null,
        content: richFromText('Tulis prosedur SOP di sini.'),
        reviewCycleDays: newReviewDays ? Number(newReviewDays) : null,
        note: 'Versi awal',
      })
      setNewSheetOpen(false)
      setNewTitle('')
      toast.success('Halaman SOP dibuat.')
      await qc.invalidateQueries({ queryKey: [listUrl] })
      navigate(`/app/pages/${created.id}`)
      setEditing(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat halaman SOP.')
    } finally {
      setCreating(false)
    }
  }

  async function savePage() {
    if (!activePage) return
    setSaving(true)
    try {
      const updated = await request<PageDetail>(`/api/alurkerja/pages/${activePage.id}`, 'PUT', {
        title: editTitle.trim(),
        scope: activePage.scope,
        folderId: editFolderId,
        content: editDoc,
        reviewCycleDays: editReviewDays ? Number(editReviewDays) : null,
        note: editNote.trim(),
      })
      qc.setQueryData([detailUrl], updated)
      setEditing(false)
      setEditNote('')
      toast.success(`Disimpan sebagai versi v${updated.currentVersionNo}.`)
      await qc.invalidateQueries({ queryKey: [listUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan halaman SOP.')
    } finally {
      setSaving(false)
    }
  }

  async function publishPage() {
    if (!activePage) return
    setPublishing(true)
    try {
      const updated = await request<PageDetail>(`/api/alurkerja/pages/${activePage.id}/publish`, 'POST')
      qc.setQueryData([detailUrl], updated)
      toast.success('Halaman SOP diterbitkan.')
      await qc.invalidateQueries({ queryKey: [listUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menerbitkan halaman SOP.')
    } finally {
      setPublishing(false)
    }
  }

  async function toggleArchive() {
    if (!activePage) return
    if (!confirmDiscardEdit()) return
    try {
      await request(`/api/alurkerja/pages/${activePage.id}`, 'PATCH', { archived: activePage.status !== 'archived' })
      toast.success(activePage.status === 'archived' ? 'Halaman dipulihkan.' : 'Halaman diarsipkan.')
      bypassUnsaved.current = true
      setEditing(false)
      await qc.invalidateQueries({ queryKey: [listUrl] })
      navigate('/app/pages')
      bypassUnsaved.current = false
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status arsip.')
    }
  }

  async function restoreVersion(versionNo: number) {
    if (!activePage) return
    if (!confirmDiscardEdit()) return
    try {
      const updated = await request<PageDetail>(`/api/alurkerja/pages/${activePage.id}/restore`, 'POST', { versionNo })
      qc.setQueryData([detailUrl], updated)
      setHistoryOpen(false)
      setEditing(false)
      toast.success(`Versi v${versionNo} dipulihkan sebagai v${updated.currentVersionNo}.`)
      await qc.invalidateQueries({ queryKey: [listUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulihkan versi.')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Halaman SOP"
        description="Tulis prosedur dan kebijakan. Setiap perubahan tersimpan di riwayat, dan halaman bisa dipasang pada tugas alur kerja."
        actions={
          <div className="flex flex-wrap gap-2">
            {activePage && (
              <Button variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
                <History className="size-4" />
                Riwayat versi
              </Button>
            )}
            {canManage && (
              <Button
                size="sm"
                onClick={() => {
                  if (!confirmDiscardEdit()) return
                  setNewSheetOpen(true)
                }}
              >
                <Plus className="size-4" />
                Halaman baru
              </Button>
            )}
          </div>
        }
      />

      {listErr && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{listErr instanceof Error ? listErr.message : 'Gagal memuat halaman SOP.'}</AlertDescription>
        </Alert>
      )}

      <Tabs
        value={scope}
        onValueChange={(v) => {
          if (!confirmDiscardEdit()) return
          bypassUnsaved.current = true
          setScope(v as LibraryScope)
          setEditing(false)
          resetEditFields()
          navigate('/app/pages')
          bypassUnsaved.current = false
        }}
      >
        <TabsList>
          <TabsTrigger value="org">Organisasi</TabsTrigger>
          <TabsTrigger value="private">Pribadi</TabsTrigger>
        </TabsList>
      </Tabs>

      {listLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : (listData?.pages ?? []).length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Belum ada halaman SOP"
          description={
            canManage
              ? 'Buat dokumen SOP agar tim memiliki panduan resmi yang selalu mutakhir.'
              : 'Belum ada halaman SOP yang terbit di sini.'
          }
          action={
            canManage ? (
              <Button size="sm" onClick={() => setNewSheetOpen(true)}>
                <Plus className="size-4" />
                Buat halaman pertama
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <aside className="min-w-0 space-y-1.5 rounded-xl border bg-card p-3">
            <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Dokumen ({listData!.pages.length})
            </p>
            {listData!.pages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  if (p.id === activeId) return
                  if (!confirmDiscardEdit()) return
                  bypassUnsaved.current = true
                  setEditing(false)
                  resetEditFields()
                  navigate(`/app/pages/${p.id}`)
                  bypassUnsaved.current = false
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  p.id === activeId
                    ? 'border-primary bg-primary/5 font-medium'
                    : 'border-transparent hover:bg-muted/60'
                }`}
              >
                <span className="truncate">{p.title}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <Badge variant={p.status === 'published' ? 'default' : 'secondary'} className="text-[10px]">
                    v{p.currentVersionNo}
                  </Badge>
                </div>
              </button>
            ))}
          </aside>

          <article className="min-w-0 space-y-4 overflow-x-hidden rounded-xl border bg-card p-4 sm:p-6">
            {detailLoading || !activePage ? (
              <Skeleton className="h-60 w-full" />
            ) : (
              <>
                <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-semibold">{activePage.title}</h2>
                      <Badge variant={activePage.status === 'published' ? 'default' : 'secondary'}>
                        {activePage.status === 'published' ? 'Terbit' : 'Draf'}
                      </Badge>
                      <Badge variant="outline">v{activePage.currentVersionNo}</Badge>
                    </div>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>Diperbarui {formatDate(activePage.updatedAt)}</span>
                      {activePage.reviewCycleDays && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3.5" />
                          Ditinjau ulang tiap {activePage.reviewCycleDays} hari (berikutnya {formatDate(activePage.nextReviewAt)})
                        </span>
                      )}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (editing) {
                            if (!confirmDiscardEdit()) return
                            resetEditFields()
                            setEditing(false)
                          } else {
                            setEditing(true)
                          }
                        }}
                      >
                        {editing ? <Eye className="size-4" /> : <Pencil className="size-4" />}
                        {editing ? 'Pratinjau' : 'Ubah'}
                      </Button>
                      {activePage.status !== 'published' && (
                        <Button size="sm" disabled={publishing} onClick={() => void publishPage()}>
                          <UploadCloud className="size-4" />
                          Terbitkan
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => void toggleArchive()}>
                        <Archive className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>

                {editing ? (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="ak-page-title">Judul SOP</Label>
                        <Input
                          id="ak-page-title"
                          value={editTitle}
                          maxLength={160}
                          onChange={(e) => setEditTitle(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="ak-page-review">Tinjau ulang setiap (hari, opsional)</Label>
                        <Input
                          id="ak-page-review"
                          type="number"
                          min={7}
                          max={3650}
                          placeholder="Mis. 90"
                          value={editReviewDays}
                          onChange={(e) => setEditReviewDays(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ak-page-folder">Folder</Label>
                      <select
                        id="ak-page-folder"
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={editFolderId ?? ''}
                        onChange={(e) => setEditFolderId(e.target.value ? Number(e.target.value) : null)}
                      >
                        <option value="">(Di luar folder)</option>
                        {(libData?.folders ?? []).map((f) => (
                          <option key={f.id} value={f.id}>{f.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Isi dokumen SOP</Label>
                      <RichEditor
                        key={`page-${activePage.id}-${activePage.currentVersionNo}`}
                        value={editDoc}
                        onChange={setEditDoc}
                        className="min-h-56"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ak-page-note">Catatan perubahan (opsional)</Label>
                      <Input
                        id="ak-page-note"
                        value={editNote}
                        maxLength={300}
                        placeholder="Ringkasan perubahan untuk riwayat versi"
                        onChange={(e) => setEditNote(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (!confirmDiscardEdit()) return
                          resetEditFields()
                          setEditing(false)
                        }}
                      >
                        Batal
                      </Button>
                      <Button size="sm" disabled={saving || !editTitle.trim()} onClick={() => void savePage()}>
                        <Save className="size-4" />
                        {saving ? 'Menyimpan...' : `Simpan versi v${activePage.currentVersionNo + 1}`}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <RichView doc={activePage.content} />
                    <CommentsPanel entityType="page" entityId={activePage.id} title="Diskusi Halaman SOP" compact />
                  </div>
                )}
              </>
            )}
          </article>
        </div>
      )}

      <FormSheet
        open={newSheetOpen}
        onOpenChange={setNewSheetOpen}
        title="Buat halaman SOP baru"
        description="Isi dokumen bisa ditulis setelah halaman dibuat."
        dirty={newTitle.trim().length > 0}
        busy={creating}
        onSubmit={() => void createPage()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-new-page-title">Judul halaman SOP</Label>
          <Input
            id="ak-new-page-title"
            value={newTitle}
            maxLength={160}
            placeholder="Mis. SOP Orientasi Hari Pertama"
            onChange={(e) => setNewTitle(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-new-page-review">Tinjau ulang setiap (hari, opsional)</Label>
          <Input
            id="ak-new-page-review"
            type="number"
            min={7}
            max={3650}
            value={newReviewDays}
            onChange={(e) => setNewReviewDays(e.target.value)}
          />
        </div>
      </FormSheet>

      <FormSheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        title="Riwayat Versi SOP"
        description="Setiap perubahan isi tersimpan sebagai versi baru, dan versi lama bisa dipulihkan."
        dirty={false}
        busy={false}
        submitLabel="Tutup"
        onSubmit={() => setHistoryOpen(false)}
      >
        <div className="space-y-3">
          {(revisions ?? []).map((rev) => (
            <div key={rev.id} className="space-y-1.5 rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={rev.versionNo === activePage?.currentVersionNo ? 'default' : 'outline'}>
                    v{rev.versionNo}
                  </Badge>
                  <span className="font-medium">{rev.title}</span>
                </div>
                <span className="text-xs text-muted-foreground">{formatDate(rev.createdAt)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {rev.note || 'Pembaruan dokumen'} · oleh {rev.createdByName}
              </p>
              {canManage && rev.versionNo !== activePage?.currentVersionNo && (
                <Button variant="outline" size="sm" className="mt-1 h-7 text-xs" onClick={() => void restoreVersion(rev.versionNo)}>
                  <RotateCcw className="size-3" />
                  Pulihkan versi ini
                </Button>
              )}
            </div>
          ))}
        </div>
      </FormSheet>
    </div>
  )
}
