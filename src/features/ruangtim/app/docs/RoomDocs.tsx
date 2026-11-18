/** @jsxImportSource react */
// A room's Dokumen & File tab (SPEC "Dokumen & File"): a folder's documents, files, and subfolders with a path back
// to the root; search, type filter, sort, archive; "Tambah berkas" (Buat dokumen, Buat folder, Unggah file).
import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, ChevronRight, Download, FileText, FileIcon, Folder, FolderPlus, ImageIcon, Lock, MoreHorizontal, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import type { DocEntry, FolderPage } from '../../contract-comm'
import { NameDialog } from '../board/BoardTools'
import { DropZone } from '../card/CardParts'
import { useFolder } from '../comm'
import { undoToast } from '../feedback'
import { fileSize, relativeTime } from '../format'
import { RoomWorkspace } from '../RoomWorkspace'
import { act, fileUrl, uploadFile } from '../tasks'
import { NewDocDialog } from './NewDocDialog'

type Kind = 'all' | DocEntry['type']
type Sort = 'name' | 'recent'

const ICONS = { folder: Folder, doc: FileText, file: FileIcon }

function Breadcrumb({ room, page }: { room: Room; page: FolderPage }) {
  const base = `/app/ruang/${room.id}/dokumen`
  return <nav aria-label="Lokasi folder" className="flex flex-wrap items-center gap-1 text-sm">
    <Link to={base} className="text-muted-foreground hover:text-foreground">Dokumen & File</Link>
    {page.path.map(step => <span key={step.id} className="flex items-center gap-1"><ChevronRight className="size-3.5 text-muted-foreground" /><Link to={`${base}/f/${step.id}`} className="text-muted-foreground hover:text-foreground">{step.name}</Link></span>)}
    {page.folder && <span className="flex items-center gap-1"><ChevronRight className="size-3.5 text-muted-foreground" /><span className="font-medium">{page.folder.name}</span></span>}
  </nav>
}

function EntryRow({ entry, room, me, archived }: { entry: DocEntry; room: Room; me: Me; archived: boolean }) {
  const [renaming, setRenaming] = useState(false)
  const [removing, setRemoving] = useState(false)
  const base = `/app/ruang/${room.id}/dokumen`
  const leader = can(room.myRole, 'item.edit')
  const Icon = entry.type === 'file' && entry.file.kind === 'image' ? ImageIcon : ICONS[entry.type]
  const href = entry.type === 'folder' ? `${base}/f/${entry.id}` : entry.type === 'doc' ? `${base}/d/${entry.id}` : null
  const mayChange = !room.archived && (leader || (entry.type === 'file' && entry.file.createdBy?.id === me.id) || entry.type === 'folder')
  const meta = entry.type === 'folder' ? `${entry.items} item` : entry.type === 'doc' ? `${entry.author ?? 'Mantan anggota'} · diubah ${relativeTime(entry.updatedAt)}` : `${fileSize(entry.file.size)} · ${entry.file.createdBy?.fullName ?? 'Mantan anggota'} · ${relativeTime(entry.updatedAt)}`
  const name = <span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{entry.name}</span>{entry.type === 'doc' && entry.secret && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Rahasia" />}</span>
  async function setArchived(on: boolean) {
    const path = entry.type === 'folder' ? `/api/ruangtim/folders/${entry.id}` : `/api/ruangtim/docs/${entry.id}`
    if (await act(path, 'PATCH', { archived: on })) {
      if (on) undoToast(`"${entry.name}" diarsipkan.`, () => act(path, 'PATCH', { archived: false }))
      else toast.success(`"${entry.name}" dipulihkan.`)
    }
  }
  return <li className="flex items-center gap-3 px-3 py-2.5 hover:bg-accent/40">
    <Icon className={entry.type === 'folder' ? 'size-5 shrink-0 fill-amber-200 text-amber-600' : 'size-5 shrink-0 text-muted-foreground'} />
    <div className="min-w-0 flex-1">
      {href ? <Link to={href} className="block text-sm font-medium hover:underline">{name}</Link>
        : <a href={entry.type === 'file' ? fileUrl(entry.id) : undefined} target="_blank" rel="noopener" className="block text-sm font-medium hover:underline">{name}</a>}
      <p className="truncate text-xs text-muted-foreground">{meta}</p>
    </div>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${entry.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {entry.type === 'file' && <DropdownMenuItem asChild><a href={fileUrl(entry.id, true)}><Download />Unduh</a></DropdownMenuItem>}
        {entry.type !== 'doc' && mayChange && !archived && <DropdownMenuItem onSelect={() => setRenaming(true)}><Pencil />Ganti nama</DropdownMenuItem>}
        {entry.type !== 'file' && mayChange && (archived
          ? <DropdownMenuItem onSelect={() => void setArchived(false)}><ArchiveRestore />Pulihkan</DropdownMenuItem>
          : <DropdownMenuItem onSelect={() => void setArchived(true)}><Archive />Arsipkan</DropdownMenuItem>)}
        {entry.type === 'file' && mayChange && <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}><Trash2 />Hapus</DropdownMenuItem>}
        {entry.type === 'doc' && <DropdownMenuItem asChild><Link to={href!}><FileText />Buka</Link></DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    <NameDialog title={entry.type === 'folder' ? 'Ganti nama folder' : 'Ganti nama berkas'} value={entry.name} open={renaming} onOpenChange={setRenaming} maxLength={entry.type === 'folder' ? 120 : 200}
      onSave={value => { if (value !== entry.name) void act(entry.type === 'folder' ? `/api/ruangtim/folders/${entry.id}` : `/api/ruangtim/files/${entry.id}`, 'PATCH', { name: value }) }} />
    <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Hapus berkas?" destructive confirmLabel="Hapus berkas" description={`"${entry.name}" hilang untuk semua orang di ruang ini.`}
      onConfirm={async () => { if (await act(`/api/ruangtim/files/${entry.id}`, 'DELETE')) toast.success('Berkas dihapus.'); setRemoving(false) }} />
  </li>
}

function Docs({ room, me, folderId }: { room: Room; me: Me; folderId: number | null }) {
  const [archived, setArchived] = useState(false)
  const { data: page, error } = useFolder(room.id, folderId, archived)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  const [sort, setSort] = useState<Sort>('name')
  const [creating, setCreating] = useState<'doc' | 'folder' | null>(null)
  const [uploading, setUploading] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const entries = useMemo(() => {
    const list = (page?.entries ?? []).filter(entry => (kind === 'all' || entry.type === kind) && entry.name.toLowerCase().includes(query.trim().toLowerCase()))
    if (sort === 'recent') list.sort((a, b) => b.updatedAt - a.updatedAt)
    return list
  }, [page, kind, query, sort])
  const mayCreate = !!page?.allowed.create && !archived
  async function upload(files: File[]) {
    setUploading(count => count + files.length)
    for (const file of files) { await uploadFile(file, folderId ? 'folder' : 'room', folderId ?? room.id); setUploading(count => count - 1) }
  }
  if (error) return <EmptyState icon={Folder} title="Folder tidak ditemukan" description={error.message} />
  const add = mayCreate ? <DropdownMenu>
    <DropdownMenuTrigger asChild><Button disabled={uploading > 0}><Plus />{uploading ? `Mengunggah ${uploading}…` : 'Tambah berkas'}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => setCreating('doc')}><FileText />Buat dokumen</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setCreating('folder')}><FolderPlus />Buat folder</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => input.current?.click()}><Upload />Unggah file</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu> : null
  return <DropZone onFiles={files => void upload(files)} disabled={!mayCreate}>
    <div className="space-y-4">
      <input ref={input} type="file" multiple hidden onChange={event => { void upload([...(event.target.files ?? [])]); event.target.value = '' }} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {page ? <Breadcrumb room={room} page={page} /> : <span />}
        <div className="flex items-center gap-2">
          <Tabs value={archived ? 'arsip' : 'aktif'} onValueChange={value => setArchived(value === 'arsip')}><TabsList><TabsTrigger value="aktif">Isi</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList></Tabs>
          {add}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari di folder ini…" className="pl-8" aria-label="Cari" />
        </div>
        <Select value={kind} onValueChange={value => setKind(value as Kind)}>
          <SelectTrigger className="w-36" aria-label="Jenis"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua jenis</SelectItem><SelectItem value="folder">Folder</SelectItem><SelectItem value="doc">Dokumen</SelectItem><SelectItem value="file">Berkas</SelectItem></SelectContent>
        </Select>
        <Select value={sort} onValueChange={value => setSort(value as Sort)}>
          <SelectTrigger className="w-36" aria-label="Urutkan"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="name">Nama A–Z</SelectItem><SelectItem value="recent">Terbaru diubah</SelectItem></SelectContent>
        </Select>
      </div>
      {!page ? <div className="h-32" role="status" aria-label="Memuat" />
        : !entries.length ? <EmptyState icon={archived ? Archive : Folder} title={archived ? 'Arsip kosong' : query || kind !== 'all' ? 'Tidak ada yang cocok' : 'Folder ini masih kosong'}
          description={archived || query || kind !== 'all' ? undefined : 'Contoh: dokumen "SOP gudang", folder "Kontrak 2026", atau unggah PDF penawaran. Seret berkas ke sini untuk mengunggah.'}
          action={archived || query || kind !== 'all' ? undefined : add} />
        : <ul className="divide-y rounded-lg border">{entries.map(entry => <EntryRow key={`${entry.type}-${entry.id}`} entry={entry} room={room} me={me} archived={archived} />)}</ul>}
    </div>
    <NewDocDialog me={me} open={creating === 'doc'} onOpenChange={open => { if (!open) setCreating(null) }} roomId={room.id} folderId={folderId} />
    <NameDialog title="Buat folder" value="" open={creating === 'folder'} onOpenChange={open => { if (!open) setCreating(null) }} maxLength={120}
      onSave={name => void act('/api/ruangtim/folders', 'POST', { roomId: room.id, parentId: folderId, name }, 'Folder dibuat.')} />
  </DropZone>
}

export default function RoomDocs() {
  const folderId = Number(useParams().folderId) || null
  return <RoomWorkspace>{(room, me) => <Docs key={folderId ?? 0} room={room} me={me} folderId={folderId} />}</RoomWorkspace>
}
