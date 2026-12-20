/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ChevronRight,
  Folder as FolderIcon,
  FolderPlus,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Workflow,
} from 'lucide-react'
import { toast } from 'sonner'
import type {
  DirectoryPayload,
  Folder,
  LibraryPayload,
  LibraryScope,
  PrincipalRef,
  RunDetail,
  WorkflowDetail,
  WorkflowSummary,
} from '@/features/alurkerja/contract'
import { richFromText } from '@/features/alurkerja/richtext'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

function encodePrincipal(ref: PrincipalRef | null | undefined): string {
  return ref ? `${ref.type}:${ref.id}` : ''
}

function decodePrincipal(raw: string): PrincipalRef | null {
  const m = /^(user|group):(\d+)$/.exec(raw)
  return m ? { type: m[1] as 'user' | 'group', id: Number(m[2]) } : null
}

export default function Library() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [scope, setScope] = useState<LibraryScope>('org')
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)

  // Folder sheet state
  const [folderSheetOpen, setFolderSheetOpen] = useState(false)
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null)
  const [folderName, setFolderName] = useState('')
  const [folderParentId, setFolderParentId] = useState<number | null>(null)
  const [savingFolder, setSavingFolder] = useState(false)
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null)

  // Create workflow sheet state
  const [wfSheetOpen, setWfSheetOpen] = useState(false)
  const [wfTitle, setWfTitle] = useState('')
  const [wfEmoji, setWfEmoji] = useState('📋')
  const [wfDesc, setWfDesc] = useState('')
  const [savingWf, setSavingWf] = useState(false)

  // Start run sheet state
  const [runTarget, setRunTarget] = useState<WorkflowDetail | null>(null)
  const [runTitle, setRunTitle] = useState('')
  const [roleMap, setRoleMap] = useState<Record<string, PrincipalRef>>({})
  const [initialRoleMap, setInitialRoleMap] = useState<Record<string, PrincipalRef>>({})
  const [startingRun, setStartingRun] = useState(false)

  const libraryUrl = `/api/alurkerja/library?scope=${scope}${showArchived ? '&archived=1' : ''}`
  const { data: lib, isLoading, error } = useQuery<LibraryPayload>({ queryKey: [libraryUrl] })
  const { data: directory } = useQuery<DirectoryPayload>({ queryKey: ['/api/alurkerja/directory'] })

  const canManageCurrent = scope === 'private' ? lib?.orgRole !== 'guest' : Boolean(lib?.canCreateOrg)

  const foldersById = useMemo(() => new Map((lib?.folders ?? []).map((f) => [f.id, f])), [lib])

  const breadcrumbs = useMemo(() => {
    const chain: Folder[] = []
    let cursor = currentFolderId
    let guard = 0
    while (cursor !== null && guard++ < 20) {
      const f = foldersById.get(cursor)
      if (!f) break
      chain.unshift(f)
      cursor = f.parentId
    }
    return chain
  }, [currentFolderId, foldersById])

  const visibleFolders = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = (lib?.folders ?? []).filter((f) => (q ? f.name.toLowerCase().includes(q) : f.parentId === currentFolderId))
    return list
  }, [lib, currentFolderId, search])

  const visibleWorkflows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (lib?.workflows ?? []).filter((w) => {
      if (q) {
        return w.title.toLowerCase().includes(q) || w.description.toLowerCase().includes(q)
      }
      return w.folderId === currentFolderId
    })
  }, [lib, currentFolderId, search])

  function switchScope(next: LibraryScope) {
    setScope(next)
    setCurrentFolderId(null)
  }

  function openNewFolder() {
    setEditingFolder(null)
    setFolderName('')
    setFolderParentId(currentFolderId)
    setFolderSheetOpen(true)
  }

  function openEditFolder(folder: Folder) {
    setEditingFolder(folder)
    setFolderName(folder.name)
    setFolderParentId(folder.parentId)
    setFolderSheetOpen(true)
  }

  async function saveFolder() {
    setSavingFolder(true)
    try {
      const payload = { name: folderName.trim(), scope, parentId: folderParentId }
      if (editingFolder) {
        await request(`/api/alurkerja/folders/${editingFolder.id}`, 'PUT', payload)
        toast.success('Folder diperbarui.')
      } else {
        await request('/api/alurkerja/folders', 'POST', payload)
        toast.success('Folder dibuat.')
      }
      setFolderSheetOpen(false)
      await qc.invalidateQueries({ queryKey: [libraryUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan folder.')
    } finally {
      setSavingFolder(false)
    }
  }

  async function confirmDeleteFolder() {
    if (!deletingFolder) return
    try {
      await request(`/api/alurkerja/folders/${deletingFolder.id}`, 'DELETE')
      toast.success('Folder dihapus.')
      if (currentFolderId === deletingFolder.id) setCurrentFolderId(deletingFolder.parentId)
      setDeletingFolder(null)
      await qc.invalidateQueries({ queryKey: [libraryUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus folder.')
      setDeletingFolder(null)
    }
  }

  async function createWorkflow() {
    setSavingWf(true)
    try {
      const created = await request<WorkflowDetail>('/api/alurkerja/workflows', 'POST', {
        title: wfTitle.trim(),
        emoji: wfEmoji.trim(),
        description: wfDesc.trim(),
        scope,
        folderId: currentFolderId,
        draft: {
          schemaVersion: 1,
          roleSlots: [],
          runDueRule: null,
          tasks: [
            {
              key: 't_1',
              title: 'Langkah Pertama',
              kind: 'task',
              isStop: false,
              widgets: [
                {
                  kind: 'content',
                  type: 'text',
                  key: 'w_intro',
                  label: 'Instruksi',
                  doc: richFromText('Tulis panduan langkah kerja di sini.'),
                },
              ],
            },
          ],
          rules: [],
        },
      })
      setWfSheetOpen(false)
      setWfTitle('')
      setWfDesc('')
      toast.success('Alur kerja dibuat.')
      navigate(`/app/workflows/${created.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat alur kerja.')
    } finally {
      setSavingWf(false)
    }
  }

  async function toggleArchive(wf: WorkflowSummary) {
    try {
      await request(`/api/alurkerja/workflows/${wf.id}`, 'PATCH', { archived: wf.status !== 'archived' })
      toast.success(wf.status === 'archived' ? 'Alur kerja dipulihkan.' : 'Alur kerja diarsipkan.')
      await qc.invalidateQueries({ queryKey: [libraryUrl] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status arsip.')
    }
  }

  async function openStartRun(wf: WorkflowSummary) {
    try {
      const detail = await request<WorkflowDetail>(`/api/alurkerja/workflows/${wf.id}`)
      const defaults: Record<string, PrincipalRef> = {}
      for (const slot of detail.draft.roleSlots) {
        if (slot.defaultAssignee) defaults[slot.key] = slot.defaultAssignee
      }
      setRunTarget(detail)
      setRunTitle(`${detail.title}`)
      setRoleMap(defaults)
      setInitialRoleMap(defaults)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuka detail alur kerja.')
    }
  }

  async function confirmStartRun() {
    if (!runTarget) return
    setStartingRun(true)
    try {
      const started = await request<RunDetail>('/api/alurkerja/runs', 'POST', {
        workflowId: runTarget.id,
        title: runTitle.trim() || runTarget.title,
        roleMap,
      })
      setRunTarget(null)
      toast.success('Eksekusi dimulai.')
      navigate(`/app/runs/${started.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulai eksekusi.')
    } finally {
      setStartingRun(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pustaka & Folder"
        description="Kelola folder SOP dan template alur kerja berversi untuk organisasi atau ruang pribadi Anda."
        actions={
          canManageCurrent ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={openNewFolder}>
                <FolderPlus className="size-4" />
                Folder baru
              </Button>
              <Button size="sm" onClick={() => setWfSheetOpen(true)}>
                <Plus className="size-4" />
                Alur kerja baru
              </Button>
            </div>
          ) : undefined
        }
      />

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error instanceof Error ? error.message : 'Gagal memuat pustaka.'}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={scope} onValueChange={(v) => switchScope(v as LibraryScope)}>
          <TabsList>
            <TabsTrigger value="org">Organisasi</TabsTrigger>
            <TabsTrigger value="private">Pribadi</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari folder atau alur kerja..."
              className="pl-8"
            />
          </div>
          <Button
            variant={showArchived ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setShowArchived((v) => !v)}
          >
            <Archive className="size-4" />
            Arsip
          </Button>
        </div>
      </div>

      {!search.trim() && (
        <nav aria-label="Breadcrumb folder" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <button
            type="button"
            className={currentFolderId === null ? 'font-medium text-foreground' : 'hover:text-foreground'}
            onClick={() => setCurrentFolderId(null)}
          >
            {scope === 'org' ? 'Pustaka Organisasi' : 'Pustaka Pribadi'}
          </button>
          {breadcrumbs.map((folder) => (
            <span key={folder.id} className="inline-flex items-center gap-1">
              <ChevronRight className="size-3.5" />
              <button
                type="button"
                className={folder.id === currentFolderId ? 'font-medium text-foreground' : 'hover:text-foreground'}
                onClick={() => setCurrentFolderId(folder.id)}
              >
                {folder.name}
              </button>
            </span>
          ))}
        </nav>
      )}

      {visibleFolders.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Folder</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleFolders.map((folder) => (
              <div
                key={folder.id}
                className="flex items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 hover:border-primary/50"
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  onClick={() => {
                    setSearch('')
                    setCurrentFolderId(folder.id)
                  }}
                >
                  <FolderIcon className="size-4 shrink-0 text-primary" />
                  <span className="truncate text-sm font-medium">{folder.name}</span>
                </button>
                {canManageCurrent && (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Ubah folder ${folder.name}`} onClick={() => openEditFolder(folder)}>
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Hapus folder ${folder.name}`} onClick={() => setDeletingFolder(folder)}>
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Alur Kerja ({visibleWorkflows.length})
        </h2>

        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="h-36 animate-pulse bg-muted/40" />
            <Card className="h-36 animate-pulse bg-muted/40" />
          </div>
        ) : visibleWorkflows.length === 0 ? (
          <EmptyState
            icon={Workflow}
            title="Belum ada alur kerja di lokasi ini"
            description={
              canManageCurrent
                ? 'Buat alur kerja pertama untuk menyusun checklist SOP yang dapat dijalankan berulang.'
                : 'Belum ada alur kerja terbit di folder ini.'
            }
            action={
              canManageCurrent ? (
                <Button size="sm" onClick={() => setWfSheetOpen(true)}>
                  <Plus className="size-4" />
                  Buat alur kerja
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleWorkflows.map((wf) => (
              <Card key={wf.id} className="flex flex-col justify-between">
                <CardHeader className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <CardTitle className="text-base">
                      {wf.emoji ? `${wf.emoji} ` : ''}
                      {wf.title}
                    </CardTitle>
                    <div className="flex flex-wrap gap-1">
                      {wf.publishedVersionNo ? (
                        <Badge variant="default">Terbit v{wf.publishedVersionNo}</Badge>
                      ) : (
                        <Badge variant="secondary">Draft</Badge>
                      )}
                      {wf.publishedVersionNo && wf.hasDraftChanges && (
                        <Badge variant="outline">Draft diubah</Badge>
                      )}
                      {wf.status === 'archived' && <Badge variant="destructive">Arsip</Badge>}
                    </div>
                  </div>
                  <CardDescription>
                    {wf.description || 'Belum ada deskripsi.'} · {wf.taskCount} tugas
                  </CardDescription>
                </CardHeader>
                <CardFooter className="flex flex-wrap gap-2">
                  {wf.publishedVersionId && wf.status === 'active' && (
                    <Button size="sm" onClick={() => void openStartRun(wf)}>
                      <Play className="size-3.5" />
                      Jalankan
                    </Button>
                  )}
                  {canManageCurrent && (
                    <>
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/app/workflows/${wf.id}`}>
                          <Pencil className="size-3.5" />
                          Edit
                        </Link>
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void toggleArchive(wf)}>
                        <Archive className="size-3.5" />
                        {wf.status === 'archived' ? 'Pulihkan' : 'Arsipkan'}
                      </Button>
                    </>
                  )}
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </section>

      <FormSheet
        open={folderSheetOpen}
        onOpenChange={setFolderSheetOpen}
        title={editingFolder ? 'Ubah folder' : 'Buat folder baru'}
        description="Kelompokkan alur kerja berdasarkan divisi atau proses."
        dirty={
          editingFolder
            ? folderName !== editingFolder.name || folderParentId !== editingFolder.parentId
            : folderName.trim().length > 0
        }
        busy={savingFolder}
        onSubmit={() => void saveFolder()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-folder-name">Nama folder</Label>
          <Input
            id="ak-folder-name"
            value={folderName}
            maxLength={120}
            placeholder="Mis. Sumber Daya Manusia"
            onChange={(e) => setFolderName(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-folder-parent">Folder induk</Label>
          <select
            id="ak-folder-parent"
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={folderParentId ?? ''}
            onChange={(e) => setFolderParentId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">(Root {scope === 'org' ? 'Organisasi' : 'Pribadi'})</option>
            {(lib?.folders ?? [])
              .filter((f) => f.id !== editingFolder?.id)
              .map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
          </select>
        </div>
      </FormSheet>

      <FormSheet
        open={wfSheetOpen}
        onOpenChange={setWfSheetOpen}
        title="Buat alur kerja baru"
        description="Setelah dibuat, Anda dapat menyusun daftar tugas, widget, form field, lalu menerbitkannya."
        dirty={wfTitle.trim().length > 0 || wfDesc.trim().length > 0}
        busy={savingWf}
        onSubmit={() => void createWorkflow()}
      >
        <div className="grid grid-cols-[72px_1fr] gap-3">
          <div className="space-y-2">
            <Label htmlFor="ak-wf-emoji">Ikon</Label>
            <Input id="ak-wf-emoji" value={wfEmoji} maxLength={8} onChange={(e) => setWfEmoji(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ak-wf-title">Judul alur kerja</Label>
            <Input
              id="ak-wf-title"
              value={wfTitle}
              maxLength={160}
              placeholder="Mis. Onboarding Karyawan Baru"
              onChange={(e) => setWfTitle(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-wf-desc">Deskripsi (opsional)</Label>
          <Textarea
            id="ak-wf-desc"
            value={wfDesc}
            maxLength={1000}
            placeholder="Tujuan singkat SOP dan kapan alur ini dijalankan"
            onChange={(e) => setWfDesc(e.target.value)}
          />
        </div>
      </FormSheet>

      <FormSheet
        open={runTarget !== null}
        onOpenChange={(open) => !open && setRunTarget(null)}
        title={`Jalankan: ${runTarget?.title ?? ''}`}
        description={`Eksekusi baru akan dipin ke versi terbit v${runTarget?.publishedVersionNo ?? 1}.`}
        dirty={
          runTarget !== null
          && (runTitle !== runTarget.title || JSON.stringify(roleMap) !== JSON.stringify(initialRoleMap))
        }
        busy={startingRun}
        submitLabel="Mulai eksekusi"
        onSubmit={() => void confirmStartRun()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-run-title">Nama eksekusi</Label>
          <Input
            id="ak-run-title"
            value={runTitle}
            maxLength={200}
            placeholder="Mis. Onboarding — Sari Rahmawati"
            onChange={(e) => setRunTitle(e.target.value)}
            required
          />
        </div>

        {(runTarget?.draft.roleSlots ?? []).length > 0 && (
          <div className="space-y-3">
            <Label>Penugasan Peran (Role Assignment)</Label>
            {runTarget!.draft.roleSlots.map((slot) => (
              <div key={slot.key} className="space-y-1">
                <Label htmlFor={`slot-${slot.key}`} className="text-xs text-muted-foreground">{slot.label}</Label>
                <select
                  id={`slot-${slot.key}`}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={encodePrincipal(roleMap[slot.key])}
                  onChange={(e) => {
                    const parsed = decodePrincipal(e.target.value)
                    setRoleMap((prev) => {
                      const next = { ...prev }
                      if (parsed) next[slot.key] = parsed
                      else delete next[slot.key]
                      return next
                    })
                  }}
                >
                  <option value="">(Gunakan penanggung jawab default / pemulai)</option>
                  {(directory?.groups ?? []).length > 0 && (
                    <optgroup label="Grup">
                      {directory!.groups.map((g) => (
                        <option key={`g-${g.id}`} value={`group:${g.id}`}>Grup: {g.name}</option>
                      ))}
                    </optgroup>
                  )}
                  {(directory?.users ?? []).length > 0 && (
                    <optgroup label="Pengguna">
                      {directory!.users.map((u) => (
                        <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.displayName} (@{u.username})</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            ))}
          </div>
        )}
      </FormSheet>

      <ConfirmDialog
        open={deletingFolder !== null}
        onOpenChange={(open) => !open && setDeletingFolder(null)}
        title={`Hapus folder "${deletingFolder?.name ?? ''}"?`}
        description="Folder hanya bisa dihapus jika sudah tidak memiliki subfolder maupun alur kerja di dalamnya."
        confirmLabel="Hapus folder"
        destructive
        onConfirm={confirmDeleteFolder}
      />
    </div>
  )
}
