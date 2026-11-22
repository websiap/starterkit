/** @jsxImportSource react */
// Contacts & groups (the "Kontak & grup" prototype screen): the recipients CS messages and scheduled
// broadcasts may reach. One number is one contact — saving a number that is already recorded adds it to the
// requested groups instead of making a second row. Opening this screen sends nothing.
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardPaste, Download, Pencil, Plus, Search, Trash2, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import type { Contact, ContactGroup, ContactList } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request, type Workspace } from '@/ui/shared'
import { useOutletContext } from 'react-router-dom'

const phone = (whatsapp: string) => `+${whatsapp.replace(/^(\d{2})(\d{3,4})(\d{4})(\d+)$/, '$1 $2-$3-$4')}`
const rp = (value: string, currency: 'IDR' | 'MYR') => displayAmount(BigInt(value), currency)
const KEY = ['/api/operasional/kontak']

type Editor = { id: number | null; name: string; whatsapp: string; salutation: string; groups: number[]; optedOut: boolean; optOutNote: string; blocked: boolean; blockedNote: string }
const emptyEditor = (groupId: number | 'all'): Editor => ({
  id: null, name: '', whatsapp: '', salutation: '', groups: groupId === 'all' ? [] : [groupId],
  optedOut: false, optOutNote: '', blocked: false, blockedNote: '',
})

function ContactSheet({ editor, groups, onClose }: { editor: Editor; groups: ContactGroup[]; onClose: () => void }) {
  const client = useQueryClient()
  const [form, setForm] = useState(editor)
  const [busy, setBusy] = useState(false)
  const fresh = form.id === null
  const save = async () => {
    setBusy(true)
    try {
      const body = { name: form.name, whatsapp: form.whatsapp, salutation: form.salutation, groups: form.groups, optedOut: form.optedOut, optOutNote: form.optOutNote, blocked: form.blocked, blockedNote: form.blockedNote }
      const result = fresh
        ? await request<{ merged: boolean }>(`/api/operasional/kontak`, 'POST', body)
        : await request<{ contact: Contact }>(`/api/operasional/kontak/${form.id}`, 'PUT', body)
      toast.success(fresh && 'merged' in result && result.merged ? 'Nomor sudah tercatat; kontaknya ditambahkan ke grup.' : 'Kontak disimpan.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  const remove = async () => {
    if (form.id === null || !window.confirm('Hapus kontak ini?')) return
    setBusy(true)
    try {
      await request(`/api/operasional/kontak/${form.id}`, 'DELETE')
      toast.success('Kontak dihapus.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal menghapus.') } finally { setBusy(false) }
  }
  return <Sheet open onOpenChange={open => { if (!open) onClose() }}>
    <SheetContent className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-md">
      <SheetHeader>
        <SheetTitle>{fresh ? 'Tambah kontak' : form.name}</SheetTitle>
        <p className="text-sm text-muted-foreground">{fresh ? 'Nomor yang sudah tercatat tidak dibuat ganda; kontaknya ditambahkan ke grup.' : 'Perubahan langsung disimpan saat tombol Simpan ditekan.'}</p>
      </SheetHeader>
      <div className="space-y-4">
        <div className="grid grid-cols-[6rem_1fr] gap-2">
          <div className="space-y-2">
            <Label htmlFor="f-sapaan">Sapaan</Label>
            <Input id="f-sapaan" value={form.salutation} maxLength={40} placeholder="Bapak" onChange={e => setForm({ ...form, salutation: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="f-name">Nama</Label>
            <Input id="f-name" value={form.name} maxLength={120} onChange={e => setForm({ ...form, name: e.target.value })} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="f-wa">Nomor WhatsApp</Label>
          <Input id="f-wa" className="tabular-nums" inputMode="tel" value={form.whatsapp} placeholder="08…" onChange={e => setForm({ ...form, whatsapp: e.target.value })} />
          <p className="text-xs text-muted-foreground">Nomor ponsel Indonesia, misalnya 081234567890.</p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Grup</p>
          {groups.length
            ? groups.map(group => <label key={group.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.groups.includes(group.id)} onCheckedChange={checked =>
                setForm({ ...form, groups: checked ? [...form.groups, group.id] : form.groups.filter(id => id !== group.id) })} />
              {group.name}
            </label>)
            : <p className="text-sm text-muted-foreground">Belum ada grup{form.id === null ? '' : ' yang bisa Anda lihat'}.</p>}
        </div>
        <div className="space-y-3 rounded-lg border p-3">
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={form.optedOut} onCheckedChange={checked => setForm({ ...form, optedOut: checked === true })} />
            <span><span className="font-medium">Berhenti berlangganan</span>
              <span className="block text-xs text-muted-foreground">Tidak menerima pesan dari jadwal grup. Tugas terkait donasinya sendiri (invoice, terima kasih) tetap dibuat.</span></span>
          </label>
          {form.optedOut && <Input value={form.optOutNote} maxLength={200} placeholder="Catatan, mis. membalas “berhenti” 12 Mar" onChange={e => setForm({ ...form, optOutNote: e.target.value })} />}
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={form.blocked} onCheckedChange={checked => setForm({ ...form, blocked: checked === true })} />
            <span><span className="font-medium">Blokir</span>
              <span className="block text-xs text-muted-foreground">Nomor ini tidak pernah dihubungi lagi, termasuk untuk tugas donasinya sendiri.</span></span>
          </label>
          {form.blocked && <Input value={form.blockedNote} maxLength={200} placeholder="Alasan blokir" onChange={e => setForm({ ...form, blockedNote: e.target.value })} />}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap justify-between gap-2 border-t pt-4">
        <div>{!fresh && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void remove()}><Trash2 />Hapus kontak</Button>}</div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
          <Button type="button" disabled={busy || !form.name.trim() || !form.whatsapp.trim()} onClick={() => void save()}>Simpan</Button>
        </div>
      </div>
    </SheetContent>
  </Sheet>
}

function GroupDialog({ initial, onClose }: { initial: ContactGroup | null; onClose: () => void }) {
  const client = useQueryClient()
  const [name, setName] = useState(initial?.name ?? '')
  const [csVisible, setCsVisible] = useState(initial?.csVisible ?? false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError('')
    try {
      const body = { name: name.trim(), csVisible }
      if (initial) await request(`/api/operasional/grup/${initial.id}`, 'PUT', body)
      else await request('/api/operasional/grup', 'POST', body)
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) { setError(err instanceof Error ? err.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{initial ? 'Ganti nama grup' : 'Grup baru'}</DialogTitle>
        {initial && <DialogDescription>Anggota grup tidak berubah saat nama diganti.</DialogDescription>}
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="dg-name">Nama grup</Label>
        <Input id="dg-name" value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={csVisible} onCheckedChange={checked => setCsVisible(checked === true)} />
        <span>Terlihat oleh CS<span className="block text-xs text-muted-foreground">CS hanya bisa melihat kontak pada grup yang dicentang.</span></span>
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
        <Button type="button" disabled={busy || !name.trim()} onClick={() => void save()}>Simpan</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function DeleteGroupDialog({ group, onClose }: { group: ContactGroup; onClose: () => void }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await request(`/api/operasional/grup/${group.id}`, 'DELETE')
      toast.success('Grup dihapus.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal menghapus.') } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Hapus grup “{group.name}”?</DialogTitle>
        <DialogDescription>Kontaknya tetap tercatat; keanggotaan pada grup ini yang hilang. Jadwal pesan grup ini ikut berhenti.</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
        <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>Hapus grup</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export default function Kontak() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const [group, setGroup] = useState<number | 'all'>('all')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'all' | 'on' | 'off'>('all')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [groupDialog, setGroupDialog] = useState<{ initial: ContactGroup | null } | null>(null)
  const [deleteGroup, setDeleteGroup] = useState<ContactGroup | null>(null)
  const query = useMemo(() => {
    const params = new URLSearchParams()
    if (group !== 'all') params.set('grup', String(group))
    if (q.trim()) params.set('q', q.trim())
    if (status !== 'all') params.set('status', status)
    return params.toString()
  }, [group, q, status])
  const { data, error, isLoading } = useQuery<ContactList>({
    queryKey: [...KEY, query],
    queryFn: () => request<ContactList>(`/api/operasional/kontak${query ? `?${query}` : ''}`, 'GET'),
  })
  const groups = data?.groups ?? []
  const contacts = data?.contacts ?? []
  const current = groups.find(g => g.id === group)
  const members = contacts.length
  const off = contacts.filter(c => c.optedOut).length
  const editOf = (contact: Contact): Editor => ({
    id: contact.id, name: contact.name, whatsapp: contact.whatsapp.startsWith('62') ? `0${contact.whatsapp.slice(2)}` : contact.whatsapp,
    salutation: contact.salutation, groups: contact.groups.map(g => g.id),
    optedOut: contact.optedOut, optOutNote: contact.optOutNote, blocked: contact.blocked, blockedNote: contact.blockedNote,
  })
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Kontak &amp; grup</h1>
        <p className="text-sm text-muted-foreground">Daftar penerima kabar dan siaran. Pesan ke grup dikirim CS sendiri lewat tugas di Tindak lanjut.</p>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="space-y-3">
        <div className="lg:hidden">
          <Label htmlFor="group-select" className="sr-only">Grup</Label>
          <Select value={String(group)} onValueChange={value => setGroup(value === 'all' ? 'all' : Number(value))}>
            <SelectTrigger id="group-select"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua kontak</SelectItem>
              {groups.map(g => <SelectItem key={g.id} value={String(g.id)}>{g.name} ({g.members})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <nav aria-label="Grup" className="hidden space-y-1 lg:block">
          {[{ id: 'all' as const, name: 'Semua kontak', members: data?.total ?? 0 }, ...groups].map(g =>
            <button key={String(g.id)} type="button" onClick={() => setGroup(g.id)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent ${g.id === group ? 'bg-accent font-medium' : ''}`}>
              <Users className="size-4" />
              <span className="min-w-0 flex-1 truncate text-left">{g.name}</span>
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{g.members}</span>
            </button>)}
        </nav>
        {admin && <Button type="button" variant="outline" className="w-full" onClick={() => setGroupDialog({ initial: null })}><Plus />Grup baru</Button>}
      </div>
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-lg font-semibold">{current ? current.name : 'Semua kontak'}</h2>
            <p className="text-sm text-muted-foreground">
              {members} kontak{off ? ` · ${off} berhenti berlangganan` : ''}{current ? '' : ' · satu nomor hanya tercatat sekali, meski ada di beberapa grup'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setEditor(emptyEditor(group))}><UserPlus />Tambah kontak</Button>
            {admin && current && <>
              <Button type="button" variant="ghost" size="icon" aria-label="Ganti nama grup" onClick={() => setGroupDialog({ initial: current })}><Pencil /></Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Hapus grup" onClick={() => setDeleteGroup(current)}><Trash2 /></Button>
            </>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="q" className="pl-8" placeholder="Cari nama atau nomor…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([['all', 'Semua'], ['on', 'Aktif'], ['off', 'Berhenti berlangganan']] as const).map(([key, label]) =>
              <button key={key} type="button" onClick={() => setStatus(key)}
                className={`rounded-full border px-3 py-1 text-sm ${status === key ? 'border-primary bg-primary/5 font-medium text-primary' : 'hover:bg-accent'}`}>{label}</button>)}
          </div>
        </div>
        {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !error && <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-3">Nama</TableHead><TableHead>WhatsApp</TableHead><TableHead>Status</TableHead>
              <TableHead>Sumber</TableHead><TableHead>Grup</TableHead><TableHead className="text-right">Donasi lunas</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {contacts.map(contact => <TableRow key={contact.id} className="cursor-pointer" onClick={() => setEditor(editOf(contact))}>
                <TableCell className="pl-3">
                  <div className="font-medium">{contact.name}</div>
                  {contact.salutation && <div className="text-xs text-muted-foreground">{contact.salutation}</div>}
                </TableCell>
                <TableCell className="tabular-nums whitespace-nowrap">{phone(contact.whatsapp)}</TableCell>
                <TableCell>{contact.blocked
                  ? <Badge variant="destructive">Diblokir</Badge>
                  : contact.optedOut ? <Badge variant="outline">Berhenti berlangganan</Badge> : <Badge variant="success">Aktif</Badge>}</TableCell>
                <TableCell className="text-muted-foreground whitespace-nowrap">{contact.source === 'donation' ? 'Dari donasi' : contact.source === 'import' ? 'Impor' : contact.source === 'migration' ? 'Migrasi DonasiAja' : 'Manual'}</TableCell>
                <TableCell><div className="flex flex-wrap gap-1">{contact.groups.map(g => <Badge key={g.id} variant="secondary">{g.name}</Badge>)}</div></TableCell>
                <TableCell className="text-right tabular-nums">
                  {contact.paidCount ? `${contact.paidCount} · ${rp(contact.paidTotal!, contact.currency!)}` : <span className="text-muted-foreground">—</span>}
                </TableCell>
              </TableRow>)}
              {!contacts.length && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                {q || status !== 'all' ? 'Tidak ada kontak yang cocok.' : group === 'all' ? 'Belum ada kontak.' : 'Grup ini belum punya anggota.'}
              </TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>}
        <p className="text-sm text-muted-foreground">{contacts.length} dari {data?.total ?? 0} kontak</p>
        {admin && <Card>
          <CardContent className="flex flex-wrap items-center gap-2 py-4">
            <Button type="button" variant="outline" size="sm"><ClipboardPaste />Tempel dari spreadsheet</Button>
            <Button type="button" variant="outline" size="sm"><Download />Ekspor</Button>
            <p className="text-xs text-muted-foreground">Impor dan ekspor kontak dibangun di fase 7.</p>
          </CardContent>
        </Card>}
      </div>
    </div>
    {editor && <ContactSheet editor={editor} groups={groups} onClose={() => setEditor(null)} />}
    {groupDialog && <GroupDialog initial={groupDialog.initial} onClose={() => setGroupDialog(null)} />}
    {deleteGroup && <DeleteGroupDialog group={deleteGroup} onClose={() => setDeleteGroup(null)} />}
  </div>
}
