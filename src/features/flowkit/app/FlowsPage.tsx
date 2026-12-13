/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FolderPlus, Pencil, Plus, Search, Sparkles, Trash2, Upload, Workflow } from 'lucide-react'
import { toast } from 'sonner'
import type { Flow, FlowDetail, Folder } from '@/features/flowkit/contract'
import type { FlowTemplate } from '@/features/flowkit/templates'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'

const STATUS_LABEL: Record<Flow['status'], string> = {
  active: 'Aktif',
  paused: 'Dijeda',
  draft: 'Draf',
}

export default function FlowsPage() {
  const navigate = useNavigate()
  const [selectedFolder, setSelectedFolder] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [creatingFlow, setCreatingFlow] = useState(false)
  const [newFlowName, setNewFlowName] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Flow | null>(null)
  const [removingFolder, setRemovingFolder] = useState<Folder | null>(null)
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [importJson, setImportJson] = useState('')

  const flowsUrl = selectedFolder === 'all'
    ? '/api/flowkit/flows'
    : `/api/flowkit/flows?folderId=${encodeURIComponent(selectedFolder)}`

  const { data: flowsData, isLoading } = useQuery<{ flows: Flow[] }>({ queryKey: [flowsUrl] })
  const { data: foldersData } = useQuery<{ folders: Folder[] }>({ queryKey: ['/api/flowkit/folders'] })
  const { data: templatesData } = useQuery<{ templates: FlowTemplate[] }>({
    queryKey: ['/api/flowkit/templates'],
    enabled: templateDialogOpen,
  })

  const folders = foldersData?.folders ?? []
  const folderNameById = new Map(folders.map(f => [f.id, f.name]))
  const q = search.trim().toLowerCase()
  const flows = (flowsData?.flows ?? []).filter(f => !q || f.name.toLowerCase().includes(q))

  async function handleCreateFlow() {
    if (!newFlowName.trim()) return
    setBusy(true)
    try {
      const folder_id = selectedFolder !== 'all' && selectedFolder !== 'none' ? Number(selectedFolder) : null
      const { flow } = await request<{ flow: Flow }>('/api/flowkit/flows', 'POST', { name: newFlowName.trim(), folder_id })
      setCreatingFlow(false)
      setNewFlowName('')
      toast.success('Alur berhasil dibuat.')
      navigate(`/app/flows/${flow.id}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal membuat alur.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateFolder() {
    if (!newFolderName.trim()) return
    setBusy(true)
    try {
      await request('/api/flowkit/folders', 'POST', { name: newFolderName.trim() })
      setCreatingFolder(false)
      setNewFolderName('')
      toast.success('Folder dibuat.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal membuat folder.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleStatus(flow: Flow) {
    const next = flow.status === 'active' ? 'paused' : 'active'
    try {
      await request(`/api/flowkit/flows/${flow.id}`, 'PATCH', { status: next })
      toast.success(next === 'active' ? 'Alur diaktifkan.' : 'Alur dijeda.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengubah status alur.')
    }
  }

  async function removeFlow(flow: Flow) {
    await request(`/api/flowkit/flows/${flow.id}`, 'DELETE')
    toast.success('Alur dihapus.')
  }

  async function removeFolder(folder: Folder) {
    await request(`/api/flowkit/folders/${folder.id}`, 'DELETE')
    if (selectedFolder === String(folder.id)) setSelectedFolder('all')
    toast.success('Folder dihapus.')
  }

  async function importPayload(payload: unknown) {
    setBusy(true)
    try {
      const { flow } = await request<{ flow: FlowDetail }>('/api/flowkit/flows/import', 'POST', payload)
      setTemplateDialogOpen(false)
      setImportJson('')
      toast.success(`Alur “${flow.name}” berhasil dibuat.`)
      navigate(`/app/flows/${flow.id}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengimpor alur.')
    } finally {
      setBusy(false)
    }
  }

  async function handleImportJson() {
    try {
      const parsed = JSON.parse(importJson)
      await importPayload(parsed)
    } catch {
      toast.error('JSON tidak valid. Periksa kembali format hasil ekspor alur.')
    }
  }

  const activeFolderObj = folders.find(f => String(f.id) === selectedFolder) ?? null

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alur Otomasi"
        description="Rangkai trigger dan langkah aksi untuk mengotomatisasi pekerjaan secara berkala atau lewat webhook."
        actions={
          <>
            <Button variant="outline" onClick={() => setTemplateDialogOpen(true)}>
              <Sparkles className="size-4" />Template &amp; Impor
            </Button>
            <Button variant="outline" onClick={() => setCreatingFolder(true)}>
              <FolderPlus className="size-4" />Folder baru
            </Button>
            <Button onClick={() => setCreatingFlow(true)}>
              <Plus className="size-4" />Buat alur
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant={selectedFolder === 'all' ? 'default' : 'outline'} onClick={() => setSelectedFolder('all')}>
            Semua
          </Button>
          <Button size="sm" variant={selectedFolder === 'none' ? 'default' : 'outline'} onClick={() => setSelectedFolder('none')}>
            Tanpa folder
          </Button>
          {folders.map(folder => (
            <Button
              key={folder.id}
              size="sm"
              variant={selectedFolder === String(folder.id) ? 'default' : 'outline'}
              onClick={() => setSelectedFolder(String(folder.id))}
            >
              {folder.name}
            </Button>
          ))}
          {activeFolderObj && (
            <Button
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              aria-label={`Hapus folder ${activeFolderObj.name}`}
              onClick={() => setRemovingFolder(activeFolderObj)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Cari nama alur…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map(i => <Card key={i} className="h-32 animate-pulse bg-muted/40" />)}
        </div>
      ) : flows.length === 0 ? (
        <EmptyState
          icon={Workflow}
          title="Belum ada alur otomasi"
          description="Mulai dari satu alur webhook atau jadwal berkala untuk menghubungkan layanan Anda."
          action={<Button onClick={() => setCreatingFlow(true)}><Plus className="size-4" />Buat alur pertama</Button>}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {flows.map(flow => (
            <Card key={flow.id} className="flex flex-col justify-between gap-4 p-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/app/flows/${flow.id}`} className="font-semibold leading-snug hover:text-primary hover:underline">
                    {flow.name}
                  </Link>
                  <Switch
                    checked={flow.status === 'active'}
                    aria-label={`Aktifkan ${flow.name}`}
                    onCheckedChange={() => void toggleStatus(flow)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant={flow.status === 'active' ? 'success' : flow.status === 'paused' ? 'warning' : 'secondary'}>
                    {STATUS_LABEL[flow.status]}
                  </Badge>
                  {flow.folder_id && folderNameById.get(flow.folder_id) && (
                    <Badge variant="outline">{folderNameById.get(flow.folder_id)}</Badge>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                <span>Diperbarui {date.format(new Date(flow.updated_at))}</span>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" asChild>
                    <Link to={`/app/flows/${flow.id}`}><Pencil className="size-3.5" />Edit</Link>
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemoving(flow)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={creatingFlow} onOpenChange={setCreatingFlow}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat alur baru</DialogTitle>
            <DialogDescription>Beri nama singkat yang menjelaskan tujuan otomasi ini.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="flow-name">Nama alur</Label>
            <Input
              id="flow-name"
              placeholder="Contoh: Notifikasi order baru"
              value={newFlowName}
              onChange={e => setNewFlowName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void handleCreateFlow() }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreatingFlow(false)} disabled={busy}>Batal</Button>
            <Button onClick={() => void handleCreateFlow()} disabled={busy || !newFlowName.trim()}>Buat &amp; buka editor</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={creatingFolder} onOpenChange={setCreatingFolder}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Folder baru</DialogTitle>
            <DialogDescription>Kelompokkan alur berdasarkan divisi atau proyek.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="folder-name">Nama folder</Label>
            <Input
              id="folder-name"
              placeholder="Contoh: Penjualan"
              value={newFolderName}
              onChange={e => setNewFolderName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void handleCreateFolder() }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreatingFolder(false)} disabled={busy}>Batal</Button>
            <Button onClick={() => void handleCreateFolder()} disabled={busy || !newFolderName.trim()}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null) }}
        destructive
        confirmLabel="Hapus alur"
        title={`Hapus “${removing?.name ?? ''}”?`}
        description="Seluruh langkah, riwayat eksekusi, dan antrean jadwal untuk alur ini akan ikut dihapus permanen."
        onConfirm={() => removing && removeFlow(removing)}
      />

      <ConfirmDialog
        open={removingFolder !== null}
        onOpenChange={(open) => { if (!open) setRemovingFolder(null) }}
        destructive
        confirmLabel="Hapus folder"
        title={`Hapus folder “${removingFolder?.name ?? ''}”?`}
        description="Alur di dalam folder ini tidak ikut terhapus dan akan dipindahkan ke “Tanpa folder”."
        onConfirm={() => removingFolder && removeFolder(removingFolder)}
      />

      <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Template Siap Pakai &amp; Impor JSON</DialogTitle>
            <DialogDescription>Mulai lebih cepat dari template otomasi atau impor file JSON hasil ekspor Flowkit.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="templates" className="pt-1">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="templates"><Sparkles className="size-3.5" />Template</TabsTrigger>
              <TabsTrigger value="import"><Upload className="size-3.5" />Impor JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="templates" className="mt-4 space-y-3">
              {(templatesData?.templates ?? []).map(tpl => (
                <Card key={tpl.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <p className="font-semibold">{tpl.name}</p>
                    <p className="text-xs text-muted-foreground">{tpl.description}</p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {tpl.tags.map(tag => <Badge key={tag} variant="secondary">{tag}</Badge>)}
                    </div>
                  </div>
                  <Button size="sm" disabled={busy} onClick={() => void importPayload({ version: tpl.version, name: tpl.name, steps: tpl.steps })}>
                    Gunakan
                  </Button>
                </Card>
              ))}
            </TabsContent>
            <TabsContent value="import" className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="import-json">JSON Alur</Label>
                <Textarea
                  id="import-json"
                  rows={8}
                  className="font-mono text-xs"
                  placeholder='{"version":1,"name":"Alur saya","steps":[...]}'
                  value={importJson}
                  onChange={e => setImportJson(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button disabled={busy || !importJson.trim()} onClick={() => void handleImportJson()}>
                  <Upload className="size-4" />Impor sebagai draf
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </div>
  )
}
