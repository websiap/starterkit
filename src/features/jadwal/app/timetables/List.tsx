/** @jsxImportSource react */
// Drafts, the published timetable, and the archive: a row for each with what it misses, and what can be done with it.
import { useState } from 'react'
import { ChevronDown, Copy, Eye, FileSpreadsheet, LayoutGrid, Pencil, Printer, Send, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { unplaced } from '../../check'
import type { DraftInfo } from '../../contract'
import type { Model } from '../../rules'
import { CARD, Field, when } from '../bits'
import { useExcel } from '../export/excel'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { useCopy } from './copy'
import { useTimetable } from './load'
import { Reasons } from './Reasons'

export function List({ items, model, onPublish }: { items: DraftInfo[]; model: Model; onPublish?: (id: number) => void }) {
  const { change } = useSchool(), [asked, setAsked] = useState<{ what: 'rename' | 'delete'; info: DraftInfo } | null>(null), [name, setName] = useState(''), dialog = { open: true, onOpenChange: () => setAsked(null) }
  return <><ul className={`${CARD} divide-y`}>{items.map(info => <Row key={info.id} info={info} model={model} onPublish={onPublish} onRename={() => { setName(info.name); setAsked({ what: 'rename', info }) }} onDelete={() => setAsked({ what: 'delete', info })} />)}</ul>
    {asked?.what === 'rename' && <ConfirmDialog {...dialog} title="Ubah nama jadwal" confirmLabel="Simpan" onConfirm={() => change('renameDraft', { id: asked.info.id, name })}><Field label="Nama jadwal">{id => <Input id={id} autoFocus maxLength={60} autoComplete="off" value={name} onChange={event => setName(event.target.value)} />}</Field></ConfirmDialog>}
    {asked?.what === 'delete' && <ConfirmDialog {...dialog} destructive title={`Hapus ${asked.info.name}?`} description="Jadwal yang dihapus tidak bisa dikembalikan." confirmLabel="Hapus jadwal" onConfirm={() => change('deleteDraft', { id: asked.info.id })} />}</>
}

function Row({ info, model, onPublish, onRename, onDelete }: { info: DraftInfo; model: Model; onPublish?: (id: number) => void; onRename: () => void; onDelete: () => void }) {
  const { state, save } = useSchool(), links = useLinks(), copy = useCopy(), excel = useExcel(), [opened, setOpened] = useState(false), draft = info.status === 'draft', archived = info.status === 'archived'
  // The archive only names its timetables: each one has a copy of the whole school.
  const { loaded, error } = useTimetable(archived ? undefined : info, model), left = loaded ? unplaced(loaded.timetable) : [], status = loaded?.status
  return <li className="space-y-3 p-3 sm:px-4"><div className="flex items-start gap-2">
    <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"><div className="min-w-0"><p className="truncate font-medium">{info.name}</p><p className="text-xs text-muted-foreground">{info.publishedAt ? `Terbit ${when(info.publishedAt)}` : when(info.createdAt)}</p></div>
      {!archived && <div className="min-w-0 text-sm">{status ? <><p className={cn(status.clashes ? 'text-destructive' : status.complete ? 'text-success' : 'text-warning')}>{status.text}</p><p className="text-xs text-muted-foreground tabular-nums">Jam kosong: kelas {status.classGaps}, guru {status.teacherGaps}{state.sites.length > 0 && ` · guru pindah lokasi ${status.siteDays} hari`}</p></> : error ? <p className="text-destructive">{error.message}</p> : <Skeleton className="h-9 w-40" />}
        {draft && left.length > 0 && <button type="button" aria-expanded={opened} className="mt-1 flex items-center gap-1 text-left text-xs font-medium hover:underline" onClick={() => setOpened(!opened)}>Kenapa tidak mendapat tempat<ChevronDown className={cn('size-3.5', opened && 'rotate-180')} /></button>}</div>}</div>
    <Button asChild variant="outline" size="sm"><Link to={links.board(info.id)} aria-label={`${draft ? 'Buka' : 'Lihat'} ${info.name} di papan`}>{draft ? <LayoutGrid /> : <Eye />}<span className="max-sm:hidden">{draft ? 'Buka di papan' : 'Lihat'}</span></Link></Button>
    {draft && onPublish && <Button size="sm" aria-label={`Terbitkan ${info.name}`} onClick={() => onPublish(info.id)}><Send /><span className="max-sm:hidden">Terbitkan</span></Button>}
    <RowActions label={`Aksi untuk ${info.name}`} actions={[{ label: 'Cetak', icon: Printer, to: links.print(info.id) }, { label: 'Unduh Excel', icon: FileSpreadsheet, onSelect: () => void excel(info) }, { label: 'Ubah nama', icon: Pencil, onSelect: onRename }, draft ? { label: 'Salin', icon: Copy, onSelect: () => void save('copyDraft', { id: info.id }, 'Draf disalin.') } : { label: 'Jadikan draf', icon: Copy, onSelect: () => void copy(info) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: onDelete, hidden: info.status === 'published' }]} /></div>
    {opened && loaded && left.length > 0 && <Reasons timetable={loaded.timetable} blocks={left} />}</li>
}
