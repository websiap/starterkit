/** @jsxImportSource react */
// `/app/peserta`: participants and their groups (SPEC 5). Only admins change them and see PINs.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, FolderInput, IdCard, KeyRound, Pencil, Plus, Trash2, UserCheck, UserX, Users } from 'lucide-react'
import { Link, useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'
import type { Group, ParticipantRow } from '../../contract'
import { AskDelete, failed, type Asking } from '../bank/Ask'
import { NATIVE_SELECT } from '../bank/Fields'
import { useWords } from '../words'
import { Groups } from './Groups'
import { Import } from './Import'

const FACETS = ['group', 'status'] as const

export default function People() {
  const { user } = useOutletContext<Workspace>(), admin = user.role === 'admin', words = useWords(), who = words.participant.toLowerCase(), team = words.group.toLowerCase()
  const table = useDataTable<ParticipantRow>({ endpoint: '/api/ujian/participants', facets: FACETS, defaultSort: 'name' }), groups = useQuery<{ groups: Group[] }>({ queryKey: ['/api/ujian/groups'] }).data?.groups ?? []
  const [picked, setPicked] = useState<Set<number>>(new Set()), [open, setOpen] = useState<'import' | 'groups' | 'move' | null>(null)
  const [form, setForm] = useState<ParticipantRow | 'new' | null>(null), [asking, setAsking] = useState<Asking | null>(null), [renew, setRenew] = useState<ParticipantRow | null>(null), [pin, setPin] = useState<{ name: string; number: string; pin: string } | null>(null)
  const rows = table.data?.items ?? [], all = rows.length > 0 && rows.every(row => picked.has(row.id)), untouched = table.data?.total === 0 && !table.state.q && !Object.keys(table.state.filters).some(id => table.state.filters[id]!.length)
  const tick = (ids: number[], on: boolean) => setPicked(old => { const next = new Set(old); for (const id of ids) if (on) next.add(id); else next.delete(id); return next })
  const change = async (ids: number[], patch: Record<string, unknown>, done: (n: number) => string) => { const { changed } = await request<{ changed: number }>('/api/ujian/participants', 'PATCH', { ids, ...patch }); toast.success(done(changed)); setPicked(new Set()) }
  const switchTo = (ids: number[], active: boolean) => change(ids, { active }, n => `${n} ${who} ${active ? 'diaktifkan' : 'dinonaktifkan'}.`)
  const facets = useMemo(() => [{ id: 'group', title: words.group, options: [...groups.map(group => ({ value: String(group.id), label: group.name })), { value: 'none', label: `Tanpa ${team}` }] }, { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'off', label: 'Nonaktif' }] }], [groups, team, words.group])
  const columns: Column<ParticipantRow>[] = [
    ...(admin ? [{ id: 'pick', header: <input type="checkbox" className="size-5 accent-primary align-middle" aria-label="Pilih semua di halaman ini" checked={all} onChange={event => tick(rows.map(row => row.id), event.target.checked)} />, className: 'w-10', cell: (row: ParticipantRow) => <input type="checkbox" className="size-5 accent-primary align-middle" aria-label={`Pilih ${row.name}`} checked={picked.has(row.id)} onChange={event => tick([row.id], event.target.checked)} /> }] : []),
    { id: 'name', header: 'Nama', sortable: true, className: 'whitespace-normal', cell: row => <span className={row.active ? '' : 'opacity-60'}><span className="font-medium break-words">{row.name}</span>{!row.active && <Badge variant="outline" className="ml-2">Nonaktif</Badge>}<span className="block text-xs text-muted-foreground sm:hidden">{[row.number, row.group_name].filter(Boolean).join(' · ')}</span></span> },
    { id: 'number', header: 'Nomor', sortable: true, className: 'hidden sm:table-cell', cell: row => row.number },
    { id: 'group_name', header: words.group, sortable: true, className: 'hidden sm:table-cell', cell: row => row.group_name || <span className="text-muted-foreground">Belum ada</span> },
    ...(admin ? [{ id: 'pin', header: 'PIN', className: 'tabular-nums', cell: (row: ParticipantRow) => row.pin }] : []),
  ]
  const remove = (row: ParticipantRow) => setAsking({ title: `Hapus ${row.name}?`, text: `${words.participant} ini keluar dari daftar dan dari semua sesi. Yang sudah punya hasil ujian tidak bisa dihapus.`, off: row.active ? () => switchTo([row.id], false) : undefined, remove: async () => { await request(`/api/ujian/participants/${row.id}`, 'DELETE'); tick([row.id], false); toast.success(`${words.participant} dihapus.`) } })
  const add = <><Button variant="outline" onClick={() => setOpen('import')}><FileSpreadsheet />Impor dari Excel</Button><Button onClick={() => setForm('new')}><Plus />Tambah {who}</Button></>
  return <div className="space-y-5">
    <PageHeader title={words.participant} description={admin ? `Setiap ${who} masuk dengan nomor dan PIN-nya.` : `Daftar ${who}. PIN dan perubahan data diurus admin.`} actions={admin && !untouched ? <><Button asChild variant="outline"><Link to="/app/peserta/kartu"><IdCard />Cetak kartu</Link></Button><Button variant="outline" onClick={() => setOpen('groups')}>Kelola {team}</Button>{add}</> : undefined} />
    {untouched ? <EmptyState icon={Users} title={`Belum ada ${who}.`} description={admin ? `Impor daftarnya dari Excel, atau tambahkan satu per satu. Untuk ujian lewat tautan, ${who} tidak perlu didaftarkan.` : 'Minta admin menambahkannya.'} action={admin && <div className="flex flex-wrap justify-center gap-2">{add}</div>} />
      : <DataTable table={table} columns={columns} rowKey={row => row.id} facets={facets} searchPlaceholder="Cari nama atau nomor" empty={`Belum ada ${who}.`} actions={admin ? row => <RowActions label={`Pilihan untuk ${row.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setForm(row) }, { label: 'Buat PIN baru', icon: KeyRound, onSelect: () => setRenew(row) }, { label: row.active ? 'Nonaktifkan' : 'Aktifkan lagi', icon: row.active ? UserX : UserCheck, onSelect: () => void switchTo([row.id], !row.active).catch(failed) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => remove(row) }]} /> : undefined} />}
    {picked.size > 0 && <div className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-xl border bg-popover p-3 shadow-lg"><span className="mr-auto text-sm font-medium">{picked.size} {who} dipilih</span><Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>Batal</Button>
      <Button variant="outline" size="sm" onClick={() => setOpen('move')}><FolderInput />Pindahkan</Button><Button asChild variant="outline" size="sm"><Link to={`/app/peserta/kartu?pilih=${[...picked].join(',')}`}><IdCard />Cetak kartu</Link></Button><Button variant="outline" size="sm" onClick={() => void switchTo([...picked], true).catch(failed)}>Aktifkan</Button><Button variant="outline" size="sm" onClick={() => void switchTo([...picked], false).catch(failed)}>Nonaktifkan</Button></div>}
    {form && <PersonForm key={form === 'new' ? 'new' : form.id} person={form === 'new' ? null : form} groups={groups} onClose={() => setForm(null)} onMade={setPin} />}
    {open === 'move' && <Move count={picked.size} groups={groups} onClose={() => setOpen(null)} onMove={group => change([...picked], { group_id: group }, n => `${n} ${who} dipindahkan.`)} />}
    <Groups open={open === 'groups'} groups={groups} onClose={() => setOpen(null)} />
    <Import open={open === 'import'} onClose={() => setOpen(null)} />
    <AskDelete asking={asking} onClose={() => setAsking(null)} />
    <ConfirmDialog open={renew !== null} onOpenChange={next => { if (!next) setRenew(null) }} title={`Buat PIN baru untuk ${renew?.name}?`} description="PIN lama langsung tidak berlaku. Kartu yang sudah dicetak perlu diganti." confirmLabel="Buat PIN baru" onConfirm={async () => { const made = await request<{ pin: string }>(`/api/ujian/participants/${renew!.id}/pin`, 'POST', {}); setPin({ name: renew!.name, number: renew!.number, ...made }) }} />
    <Dialog open={pin !== null} onOpenChange={next => { if (!next) setPin(null) }}><DialogContent><DialogHeader><DialogTitle>{pin?.name}</DialogTitle><DialogDescription>Berikan nomor dan PIN ini kepada {who} yang bersangkutan.</DialogDescription></DialogHeader>
      <dl className="grid grid-cols-2 gap-4 rounded-lg bg-muted p-4"><div><dt className="text-sm text-muted-foreground">Nomor</dt><dd className="text-xl font-semibold break-all">{pin?.number}</dd></div><div><dt className="text-sm text-muted-foreground">PIN</dt><dd className="text-xl font-semibold tabular-nums">{pin?.pin}</dd></div></dl><DialogFooter><Button onClick={() => setPin(null)}>Selesai</Button></DialogFooter></DialogContent></Dialog>
  </div>
}

export function GroupSelect({ id, groups, value, onChange }: { id: string; groups: Group[]; value: number | null; onChange: (group: number | null) => void }) {
  const team = useWords().group.toLowerCase()
  return <select id={id} className={`${NATIVE_SELECT} w-full`} value={value ?? ''} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}><option value="">Tanpa {team}</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
}

function PersonForm({ person, groups, onClose, onMade }: { person: ParticipantRow | null; groups: Group[]; onClose: () => void; onMade: (made: { name: string; number: string; pin: string }) => void }) {
  const first = { number: person?.number ?? '', name: person?.name ?? '', group_id: person?.group_id ?? null }, words = useWords()
  const [value, setValue] = useState(first), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function save() {
    setBusy(true); setError('')
    try {
      if (person) await request(`/api/ujian/participants/${person.id}`, 'PUT', value)
      else { const { pin } = await request<{ pin: string }>('/api/ujian/participants', 'POST', value); onMade({ name: value.name.trim(), number: value.number.trim(), pin }) }
      if (person) toast.success('Perubahan disimpan.')
      onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={person ? `Ubah ${words.participant.toLowerCase()}` : `${words.participant} baru`} description={person ? undefined : 'PIN dibuat otomatis setelah disimpan.'} dirty={JSON.stringify(first) !== JSON.stringify(value)} busy={busy} onSubmit={() => void save()}>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
    <div className="space-y-2"><Label htmlFor="person-number">Nomor</Label><Input id="person-number" autoFocus={!person} maxLength={30} autoComplete="off" value={value.number} onChange={event => setValue({ ...value, number: event.target.value })} /><p className="text-xs text-muted-foreground">Misalnya NIS atau nomor ujian. Dipakai untuk masuk.</p></div>
    <div className="space-y-2"><Label htmlFor="person-name">Nama</Label><Input id="person-name" maxLength={100} autoComplete="off" value={value.name} onChange={event => setValue({ ...value, name: event.target.value })} /></div>
    <div className="space-y-2"><Label htmlFor="person-group">{words.group}</Label><GroupSelect id="person-group" groups={groups} value={value.group_id} onChange={group_id => setValue({ ...value, group_id })} /></div>
  </FormSheet>
}

function Move({ count, groups, onClose, onMove }: { count: number; groups: Group[]; onClose: () => void; onMove: (group: number | null) => Promise<void> }) {
  const [group, setGroup] = useState<number | null>(groups[0]?.id ?? null), words = useWords()
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent><DialogHeader><DialogTitle>Pindahkan {count} {words.participant.toLowerCase()}</DialogTitle><DialogDescription>Sesi yang diatur per {words.group.toLowerCase()} ikut menyesuaikan.</DialogDescription></DialogHeader>
    <div className="space-y-2"><Label htmlFor="move-group">Ke {words.group.toLowerCase()}</Label><GroupSelect id="move-group" groups={groups} value={group} onChange={setGroup} /></div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={() => void onMove(group).then(onClose, failed)}>Pindahkan</Button></DialogFooter></DialogContent></Dialog>
}
