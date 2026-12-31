/** @jsxImportSource react */
// The menu of terms: look at another one, add one (empty or with the lessons of another), rename, activate, delete.
import { useState } from 'react'
import { Check as Tick, ChevronsUpDown, Pencil, Plus, Star, Trash2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { byId } from '../../data'
import { Field, SELECT } from '../bits'
import { useSchool } from '../school'

export function Terms() {
  const { state, change } = useSchool(), [, setParams] = useSearchParams(), [open, setOpen] = useState<'add' | 'rename' | 'activate' | 'delete' | null>(null)
  const [name, setName] = useState(''), [from, setFrom] = useState(0), { terms, lessons } = state, current = byId(terms, state.term)
  if (!current) return null // just deleted; the page is on its way to the active one
  const look = (id: number | null) => setParams(now => { if (id) now.set('semester', String(id)); else now.delete('semester'); return now })
  const start = (what: NonNullable<typeof open>) => { setName(what === 'rename' ? current.name : ''); setFrom(current.id); setOpen(what) }
  const field = (label: string) => <Field label={label}>{id => <Input id={id} maxLength={60} autoFocus autoComplete="off" value={name} onChange={event => setName(event.target.value)} />}</Field>
  const dialog = { open: true, onOpenChange: () => setOpen(null) }
  return <>
    <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" className="max-w-full" aria-label={`Semester ${current.name}`}><span className="truncate">{current.name}</span>{!current.active && <span className="font-normal text-warning">tidak aktif</span>}<ChevronsUpDown className="text-muted-foreground" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56"><DropdownMenuLabel>Semester</DropdownMenuLabel>{terms.map(term => <DropdownMenuItem key={term.id} onSelect={() => look(term.active ? null : term.id)}><Tick className={term.id === current.id ? '' : 'invisible'} />{term.name}{term.active && <span className="ml-auto text-xs text-muted-foreground">aktif</span>}</DropdownMenuItem>)}
        <DropdownMenuSeparator /><DropdownMenuItem onSelect={() => start('add')}><Plus />Semester baru</DropdownMenuItem><DropdownMenuItem onSelect={() => start('rename')}><Pencil />Ubah nama</DropdownMenuItem>
        {!current.active && <><DropdownMenuItem onSelect={() => start('activate')}><Star />Jadikan aktif</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => start('delete')}><Trash2 />Hapus semester ini</DropdownMenuItem></>}</DropdownMenuContent></DropdownMenu>
    {open === 'add' && <ConfirmDialog {...dialog} title="Semester baru" description="Guru, kelas, mapel, ruang, dan pola jam dipakai bersama oleh semua semester." confirmLabel="Buat" onConfirm={async () => { const { result } = await change('addTerm', { name, copyFrom: from || null }); look(result.id) }}>
      {field('Nama semester')}<Field label="Pelajaran dan waktu kosong">{id => <select id={id} className={`${SELECT} w-full`} value={from} onChange={event => setFrom(Number(event.target.value))}>{terms.map(({ id, name }) => <option key={id} value={id}>Salin dari {name}</option>)}<option value={0}>Mulai dari kosong</option></select>}</Field></ConfirmDialog>}
    {open === 'rename' && <ConfirmDialog {...dialog} title="Ubah nama semester" confirmLabel="Simpan" onConfirm={() => change('renameTerm', { id: current.id, name })}>{field('Nama semester')}</ConfirmDialog>}
    {open === 'activate' && <ConfirmDialog {...dialog} title={`Jadikan ${current.name} aktif?`} description="Semester aktif yang terbuka lebih dulu, dan jadwalnya yang dilihat guru." confirmLabel="Jadikan aktif" onConfirm={() => change('activateTerm', { id: current.id })} />}
    {open === 'delete' && <ConfirmDialog {...dialog} destructive title={`Hapus ${current.name}?`} description={`${lessons.length} pelajaran dan semua jadwal semester ini ikut terhapus. Tulis nama semesternya untuk melanjutkan.`} confirmLabel="Hapus semester" onConfirm={async () => { await change('deleteTerm', { id: current.id, name }); look(null) }}>{field(`Tulis: ${current.name}`)}</ConfirmDialog>}
  </>
}
