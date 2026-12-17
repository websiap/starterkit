/** @jsxImportSource react */
// Kelola label (Pengaturan ruang): the labels of the room's board with how many tasks use each, rename or recolor,
// delete. Leaders only (`list.manage`); the API checks it again.
import { useEffect, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'
import type { Room } from '../contract'
import { LABEL_COLORS, type Label, type LabelColor } from '../contract-tasks'
import { LabelChip } from './board/CardTile'
import { SensitiveDialog } from './feedback'
import { LABEL_COLOR_NAMES, LABEL_STYLES } from './styles'
import { act, useBoard } from './tasks'
import { write } from './write'

/** The API address of one label. */
const labelKey = (id: number) => `/api/ruangtim/labels/${id}`

export function RoomLabels({ room }: { room: Room }) {
  const { data: board } = useBoard(room.id)
  const [editing, setEditing] = useState<Label | null>(null)
  const [removing, setRemoving] = useState<Label | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<LabelColor>('gray')
  useEffect(() => { if (editing) { setName(editing.name); setColor(editing.color) } }, [editing])
  if (!board) return null
  const used = new Map<number, number>()
  for (const card of board.cards) for (const id of card.labels) used.set(id, (used.get(id) ?? 0) + 1)
  const trimmed = name.trim()
  const taken = !!editing && board.labels.some(label => label.id !== editing.id && label.name.toLowerCase() === trimmed.toLowerCase())
  const changed = !!editing && (trimmed !== editing.name || color !== editing.color)
  // Throws so the dialog stays open with its text and shows the reason (ConfirmDialog toasts the message).
  async function save() {
    if (!editing) return
    if (!trimmed) throw new Error('Nama label wajib diisi.')
    if (taken) throw new Error('Sudah ada label dengan nama itu.')
    if (!changed) return
    await write(labelKey(editing.id), 'PATCH', { name: trimmed, color })
    toast.success('Label disimpan.')
  }
  return <Card>
    <CardHeader>
      <CardTitle>Label ({board.labels.length})</CardTitle>
      <CardDescription>Ganti nama atau warna label, atau hapus yang sudah tidak dipakai. Label baru dibuat dari kartu tugas.</CardDescription>
    </CardHeader>
    <CardContent>
      {board.labels.length === 0
        ? <p className="text-sm text-muted-foreground">Belum ada label di ruang ini.</p>
        : <ul className="divide-y">{board.labels.map(label => {
          const count = used.get(label.id) ?? 0
          return <li key={label.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1"><LabelChip label={label} className="text-xs" /></div>
            <span className="text-xs text-muted-foreground">{count ? `${count} tugas` : 'Tidak dipakai'}</span>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Ubah label ${label.name}`} onClick={() => setEditing(label)}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label={`Hapus label ${label.name}`} onClick={() => setRemoving(label)}><Trash2 /></Button>
          </li>
        })}</ul>}
    </CardContent>
    <SensitiveDialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null) }} title="Ubah label" action="Simpan"
      effect={taken ? 'Sudah ada label dengan nama itu.' : 'Perubahan terlihat di semua tugas yang memakai label ini.'}
      onConfirm={save}>
      <div className="space-y-3">
        <Input value={name} onChange={event => setName(event.target.value)} maxLength={40} aria-label="Nama label" aria-invalid={taken || !trimmed} />
        <div className="flex flex-wrap gap-1">{LABEL_COLORS.map(option => <button key={option} type="button" aria-label={LABEL_COLOR_NAMES[option]} aria-pressed={color === option}
          onClick={() => setColor(option)} className={cn('size-6 rounded', LABEL_STYLES[option], color === option && 'ring-2 ring-primary ring-offset-1')} />)}</div>
        {trimmed && <LabelChip label={{ id: 0, name: trimmed, color }} className="text-xs" />}
      </div>
    </SensitiveDialog>
    <SensitiveDialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null) }} title={`Hapus label "${removing?.name}"?`} destructive action="Hapus label"
      effect={removing && used.get(removing.id) ? `Label ini dilepas dari ${used.get(removing.id)} tugas. Tugasnya tetap ada.` : 'Label ini tidak dipakai tugas mana pun.'}
      onConfirm={async () => { if (removing) await act(labelKey(removing.id), 'DELETE', undefined, 'Label dihapus.'); setRemoving(null) }} />
  </Card>
}
