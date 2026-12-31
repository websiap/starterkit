/** @jsxImportSource react */
// The drafts of the term. A draft follows the data, so its numbers are worked out here and now.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Copy, LayoutGrid, Pencil, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { statusOf, unplaced } from '../../check'
import type { Draft, DraftInfo } from '../../contract'
import { draftsOf } from '../../data'
import { open, type Model } from '../../rules'
import { CARD, Field } from '../bits'
import { useLinks } from '../links'
import { draftKey, useSchool } from '../school'
import { Reasons } from './Make'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function Drafts({ model }: { model: Model }) {
  const { state, change, save } = useSchool(), drafts = draftsOf(state), [asked, setAsked] = useState<{ what: 'rename' | 'delete'; draft: DraftInfo } | null>(null), [name, setName] = useState('')
  if (!drafts.length) return null
  const dialog = { open: true, onOpenChange: () => setAsked(null) }
  return <section className="space-y-2 border-t pt-5" aria-label="Draf"><h3 className="font-semibold">Draf</h3><p className="text-sm text-muted-foreground">Setiap kali membuat jadwal, hasilnya disimpan di sini. Bandingkan, lalu hapus yang tidak dipakai.</p>
    <ul className={`${CARD} divide-y`}>{drafts.map(draft => <Row key={draft.id} draft={draft} model={model} onRename={() => { setName(draft.name); setAsked({ what: 'rename', draft }) }} onCopy={() => void save('copyDraft', { id: draft.id }, 'Draf disalin.')} onDelete={() => setAsked({ what: 'delete', draft })} />)}</ul>
    {asked?.what === 'rename' && <ConfirmDialog {...dialog} title="Ubah nama draf" confirmLabel="Simpan" onConfirm={() => change('renameDraft', { id: asked.draft.id, name })}><Field label="Nama draf">{id => <Input id={id} autoFocus maxLength={60} autoComplete="off" value={name} onChange={event => setName(event.target.value)} />}</Field></ConfirmDialog>}
    {asked?.what === 'delete' && <ConfirmDialog {...dialog} destructive title={`Hapus ${asked.draft.name}?`} description="Draf yang dihapus tidak bisa dikembalikan." confirmLabel="Hapus draf" onConfirm={() => change('deleteDraft', { id: asked.draft.id })} />}
  </section>
}

function Row({ draft, model, onRename, onCopy, onDelete }: { draft: DraftInfo; model: Model; onRename: () => void; onCopy: () => void; onDelete: () => void }) {
  const { state } = useSchool(), links = useLinks(), [opened, setOpened] = useState(false), { data, error } = useQuery<Draft>({ queryKey: draftKey(draft), staleTime: Infinity })
  const timetable = useMemo(() => data && open(model, data.placements), [data, model]), status = useMemo(() => timetable && statusOf(state, timetable), [state, timetable])
  const left = timetable ? unplaced(timetable) : []
  return <li className="space-y-3 p-3 sm:px-4"><div className="flex items-start gap-3">
    <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"><div className="min-w-0"><p className="truncate font-medium">{draft.name}</p><p className="text-xs text-muted-foreground">{when.format(new Date(draft.createdAt))}</p></div>
      <div className="min-w-0 text-sm">{status ? <><p className={cn(status.clashes ? 'text-destructive' : status.complete ? 'text-success' : 'text-warning')}>{status.text}</p><p className="text-xs text-muted-foreground tabular-nums">Jam kosong: kelas {status.classGaps}, guru {status.teacherGaps}{state.sites.length > 0 && ` · guru pindah lokasi ${status.siteDays} hari`}</p></> : error ? <p className="text-destructive">{error.message}</p> : <Skeleton className="h-9 w-40" />}
        {left.length > 0 && <button type="button" aria-expanded={opened} className="mt-1 flex items-center gap-1 text-xs font-medium hover:underline" onClick={() => setOpened(!opened)}>Kenapa tidak mendapat tempat<ChevronDown className={cn('size-3.5', opened && 'rotate-180')} /></button>}</div></div>
    <Button asChild variant="outline" size="sm"><Link to={links.board(draft.id)} aria-label={`Buka ${draft.name} di papan`}><LayoutGrid /><span className="max-sm:hidden">Buka di papan</span></Link></Button>
    <RowActions label={`Aksi untuk ${draft.name}`} actions={[{ label: 'Ubah nama', icon: Pencil, onSelect: onRename }, { label: 'Salin', icon: Copy, onSelect: onCopy }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: onDelete }]} /></div>
    {opened && timetable && left.length > 0 && <Reasons timetable={timetable} blocks={left} />}</li>
}
