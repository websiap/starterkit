/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { request } from '@/ui/shared'
import type { Group } from '../../contract'
import { AskDelete, failed, type Asking } from '../bank/Ask'
import { useWords } from '../words'

export function Groups({ open, groups, onClose }: { open: boolean; groups: Group[]; onClose: () => void }) {
  const words = useWords(), team = words.group.toLowerCase(), who = words.participant.toLowerCase()
  const [name, setName] = useState(''), [editing, setEditing] = useState<{ id: number; name: string } | null>(null), [asking, setAsking] = useState<Asking | null>(null)
  const add = (event: FormEvent) => { event.preventDefault(); if (name.trim()) void request('/api/ujian/groups', 'POST', { name }).then(() => { setName(''); toast.success(`${words.group} ditambahkan.`) }, failed) }
  const rename = (event: FormEvent) => { event.preventDefault(); if (editing) void request(`/api/ujian/groups/${editing.id}`, 'PUT', { name: editing.name }).then(() => setEditing(null), failed) }
  const remove = (group: Group) => setAsking({ title: `Hapus ${group.name}?`, text: group.participants ? `${group.participants} ${who} di dalamnya tetap ada, tanpa ${team}. Sesi yang memakai ${team} ini kehilangan ${who} tersebut.` : `Tidak ada ${who} di dalamnya.`, remove: async () => { await request(`/api/ujian/groups/${group.id}`, 'DELETE'); toast.success(`${words.group} dihapus.`) } })
  return <><Dialog open={open} onOpenChange={next => { if (!next) onClose() }}><DialogContent className="max-h-[85dvh] grid-rows-[auto_auto_1fr] overflow-hidden"><DialogHeader><DialogTitle>Kelola {team}</DialogTitle><DialogDescription>Sesi ujian bisa dibuka untuk satu {team} sekaligus.</DialogDescription></DialogHeader>
    <form onSubmit={add} className="flex gap-2"><Input aria-label={`Nama ${team} baru`} placeholder={`Nama ${team} baru`} maxLength={60} value={name} onChange={event => setName(event.target.value)} /><Button type="submit" disabled={!name.trim()}>Tambah</Button></form>
    <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">{groups.map(group => <li key={group.id} className="flex items-center gap-1 py-1.5 pr-1.5 pl-3">{editing?.id === group.id
      ? <form onSubmit={rename} className="flex flex-1 items-center gap-1"><Input autoFocus aria-label="Nama" maxLength={60} value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /><Button type="submit" variant="ghost" size="icon" aria-label="Simpan"><Check /></Button><Button type="button" variant="ghost" size="icon" aria-label="Batal" onClick={() => setEditing(null)}><X /></Button></form>
      : <><span className="min-w-0 flex-1 text-sm break-words">{group.name} <span className="text-muted-foreground">· {group.participants} {who}</span></span><Button variant="ghost" size="icon" aria-label={`Ubah ${group.name}`} onClick={() => setEditing({ id: group.id, name: group.name })}><Pencil /></Button><Button variant="ghost" size="icon" aria-label={`Hapus ${group.name}`} onClick={() => remove(group)}><Trash2 /></Button></>}</li>)}
      {!groups.length && <li className="p-6 text-center text-sm text-muted-foreground">Belum ada {team}.</li>}</ul>
  </DialogContent></Dialog><AskDelete asking={asking} onClose={() => setAsking(null)} /></>
}
