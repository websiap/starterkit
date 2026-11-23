/** @jsxImportSource react */
// Contacts & groups (the "Kontak & grup" prototype screen): the recipients CS messages and scheduled
// broadcasts may reach. One number is one contact — saving a number that is already recorded adds it to the
// requested groups instead of making a second row. Opening this screen sends nothing.
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, ClipboardPaste, Pencil, Plus, Search, Trash2, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import type { Contact, ContactGroup, ContactList, ScheduleView } from '@/features/donations/contract'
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request, type Workspace } from '@/ui/shared'
import { Link, useOutletContext } from 'react-router-dom'

const phone = (whatsapp: string) => `+${whatsapp.replace(/^(\d{2})(\d{3})(\d{4})(\d*)$/, '$1 $2-$3-$4')}`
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
    {/* An existing contact opens without focusing (and selecting) its first field; a new one starts typing at once. */}
    <SheetContent className="flex w-full flex-col gap-0 sm:max-w-md" onOpenAutoFocus={event => { if (!fresh) event.preventDefault() }}>
      <SheetHeader className="pr-10">
        <SheetTitle>{fresh ? 'Tambah kontak' : form.name}</SheetTitle>
        <SheetDescription>{fresh ? 'Nomor yang sudah tercatat tidak dibuat ganda; kontaknya ditambahkan ke grup.' : 'Perubahan baru tersimpan setelah Anda menekan Simpan.'}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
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
      <div className="flex flex-wrap justify-between gap-2 border-t p-4">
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

const RULE_LABEL: Record<ScheduleView['rule'], string> = { once: 'Sekali', daily: 'Setiap hari', weekly: 'Setiap minggu', monthly: 'Setiap bulan' }
const WEEKDAYS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const ZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']

type ScheduleForm = {
  name: string; rule: ScheduleView['rule']; weekday: number | null; monthday: number | null; time: string
  timezone: string; startAt: string; batchSize: number; batchDelayMinutes: number; assignee: number | null; paused: boolean
}

/** The schedule form: one rule turning into occurrences, each occurrence into a batch of tasks in Tindak lanjut. */
function ScheduleDialog({ group, initial, onClose }: { group: ContactGroup; initial: ScheduleView | null; onClose: () => void }) {
  const client = useQueryClient()
  const [form, setForm] = useState<ScheduleForm & { templateId: number | null }>({
    name: initial?.name ?? '', rule: initial?.rule ?? 'daily', weekday: initial?.weekday ?? 5, monthday: initial?.monthday ?? 1,
    time: initial?.time ?? '09:00', timezone: initial?.timezone ?? 'Asia/Jakarta',
    startAt: initial?.startAt ?? new Date().toISOString().slice(0, 10), templateId: initial?.templateId ?? null,
    batchSize: initial?.batchSize ?? 50, batchDelayMinutes: initial?.batchDelayMinutes ?? 0,
    assignee: initial?.assignee ?? null, paused: initial?.paused ?? false,
  })
  const [busy, setBusy] = useState(false)
  const templates = useQuery({ queryKey: ['/api/admin/pesan'], queryFn: () => request<{ templates: { id: number; name: string }[] }>('/api/admin/pesan', 'GET'), retry: false })
  const staff = useQuery({ queryKey: ['/api/admin/anggota'], queryFn: () => request<{ items: { userId: number; name: string; kind: string }[] }>('/api/admin/anggota', 'GET'), retry: false })
  const csList = (staff.data?.items ?? []).filter(entry => entry.kind === 'cs' || entry.kind === 'admin')
  const save = async () => {
    if (!form.templateId) return
    setBusy(true)
    try {
      await request(initial ? `/api/operasional/jadwal/${initial.id}` : '/api/operasional/jadwal', initial ? 'PUT' : 'POST', { ...form, templateId: form.templateId, groupId: group.id })
      toast.success('Jadwal disimpan. Tugasnya muncul di Tindak lanjut saat jatuh tempo.')
      void client.invalidateQueries({ queryKey: ['/api/operasional/jadwal'] })
      onClose()
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{initial ? 'Ubah jadwal' : 'Jadwal pesan baru'}</DialogTitle>
        <DialogDescription>Untuk grup {group.name}. Saat jatuh tempo, jadwal membuat tugas untuk CS di Tindak lanjut — tidak mengirim apa pun sendiri.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="ds-name">Nama jadwal</Label>
          <Input id="ds-name" value={form.name} maxLength={80} placeholder="Misal: Kabar mingguan" onChange={e => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-rule">Ulangi</Label>
          <Select value={form.rule} onValueChange={value => setForm({ ...form, rule: value as ScheduleView['rule'] })}>
            <SelectTrigger id="ds-rule"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="once">Sekali</SelectItem>
              <SelectItem value="daily">Setiap hari</SelectItem>
              <SelectItem value="weekly">Setiap minggu</SelectItem>
              <SelectItem value="monthly">Setiap bulan</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {form.rule === 'weekly' && <div className="space-y-2">
          <Label htmlFor="ds-day">Hari</Label>
          <Select value={String(form.weekday ?? 5)} onValueChange={value => setForm({ ...form, weekday: Number(value) })}>
            <SelectTrigger id="ds-day"><SelectValue /></SelectTrigger>
            <SelectContent>{WEEKDAYS.map((label, index) => <SelectItem key={index} value={String(index)}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        {form.rule === 'monthly' && <div className="space-y-2">
          <Label htmlFor="ds-monthday">Tanggal (1–31)</Label>
          <Input id="ds-monthday" type="number" min={1} max={31} value={form.monthday ?? 1}
            onChange={e => setForm({ ...form, monthday: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
        </div>}
        <div className="space-y-2">
          <Label htmlFor="ds-time">Jam</Label>
          <Input id="ds-time" type="time" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-zone">Zona waktu</Label>
          <Select value={form.timezone} onValueChange={value => setForm({ ...form, timezone: value })}>
            <SelectTrigger id="ds-zone"><SelectValue /></SelectTrigger>
            <SelectContent>{ZONES.map(zone => <SelectItem key={zone} value={zone}>{zone}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-start">Mulai tanggal</Label>
          <Input id="ds-start" type="date" value={form.startAt} onChange={e => setForm({ ...form, startAt: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-template">Template pesan</Label>
          <Select value={form.templateId ? String(form.templateId) : ''} onValueChange={value => setForm({ ...form, templateId: Number(value) })}>
            <SelectTrigger id="ds-template"><SelectValue placeholder="Pilih template" /></SelectTrigger>
            <SelectContent>{(templates.data?.templates ?? []).map(t => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Sapaan dan nama diisi per kontak.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-cs">Tugas untuk</Label>
          <Select value={form.assignee === null ? 'all' : String(form.assignee)} onValueChange={value => setForm({ ...form, assignee: value === 'all' ? null : Number(value) })}>
            <SelectTrigger id="ds-cs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Dibagi ke semua CS</SelectItem>
              {csList.map(entry => <SelectItem key={entry.userId} value={String(entry.userId)}>{entry.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-batch">Ukuran batch</Label>
          <Input id="ds-batch" type="number" min={1} max={500} value={form.batchSize} onChange={e => setForm({ ...form, batchSize: Math.max(1, Math.min(500, Number(e.target.value) || 1)) })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ds-delay">Jeda antar batch (menit)</Label>
          <Input id="ds-delay" type="number" min={0} max={1440} value={form.batchDelayMinutes} onChange={e => setForm({ ...form, batchDelayMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)) })} />
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <Checkbox checked={form.paused} onCheckedChange={checked => setForm({ ...form, paused: checked === true })} />
          <span>Dijeda<span className="block text-xs text-muted-foreground">Kejadian yang terlewat saat dijeda tidak dibuat ulang.</span></span>
        </label>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
        <Button type="button" disabled={busy || !form.name.trim() || !form.templateId} onClick={() => void save()}>Simpan jadwal</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** The schedules card under a selected group: what will create tasks, and when. */
function SchedulesCard({ group, admin }: { group: ContactGroup; admin: boolean }) {
  const client = useQueryClient()
  const [dialog, setDialog] = useState<ScheduleView | 'new' | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const { data, isLoading } = useQuery({
    queryKey: ['/api/operasional/jadwal', group.id],
    queryFn: () => request<{ schedules: ScheduleView[] }>(`/api/operasional/jadwal?groupId=${group.id}`, 'GET'),
  })
  const schedules = data?.schedules ?? []
  const act = async (id: number, run: () => Promise<unknown>, message: string) => {
    setBusy(id)
    try { await run(); toast.success(message); void client.invalidateQueries({ queryKey: ['/api/operasional/jadwal'] }) }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal.') } finally { setBusy(null) }
  }
  const describe = (s: ScheduleView) => {
    const day = s.rule === 'weekly' ? ` · ${WEEKDAYS[s.weekday ?? 0]}` : s.rule === 'monthly' ? ` · tgl ${s.monthday}` : ''
    return `${RULE_LABEL[s.rule]}${day} · ${s.time} ${s.timezone.split('/')[1] ?? s.timezone} · ${s.templateName} · ${s.assigneeName ?? 'semua CS'}${s.paused ? ' · dijeda' : ''}`
  }
  return <Card className="gap-0 py-0">
    <CardContent className="space-y-3 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Jadwal pesan ke grup ini</h3>
          <p className="text-sm text-muted-foreground">Saat jatuh tempo, jadwal membuat tugas untuk CS di Tindak lanjut. Kontak yang berhenti berlangganan dilewati.</p>
        </div>
        {admin && <Button type="button" variant="outline" size="sm" onClick={() => setDialog('new')}><CalendarPlus />Jadwal baru</Button>}
      </div>
      {isLoading && <Skeleton className="h-16 w-full" />}
      {!isLoading && !schedules.length && <p className="text-sm text-muted-foreground">Belum ada jadwal.</p>}
      {!!schedules.length && <div className="divide-y rounded-lg border">
        {schedules.map(s => <div key={s.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">{s.name}</p>
            <p className="text-xs text-muted-foreground">{describe(s)}</p>
          </div>
          {s.paused ? <Badge variant="warning">Dijeda</Badge> : <Badge variant="success">Aktif</Badge>}
          {admin && <>
            <Button type="button" variant="ghost" size="sm" disabled={busy === s.id}
              onClick={() => void act(s.id, () => request(`/api/operasional/jadwal/${s.id}`, 'PUT', { ...s, paused: !s.paused }), s.paused ? 'Jadwal aktif.' : 'Jadwal dijeda.')}>{s.paused ? 'Aktifkan' : 'Jeda'}</Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Ubah jadwal" onClick={() => setDialog(s)}><Pencil /></Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Hapus jadwal" disabled={busy === s.id}
              onClick={() => { if (window.confirm(`Hapus jadwal ${s.name}? Tugas yang sudah dibuat tetap ada.`)) void act(s.id, () => request(`/api/operasional/jadwal/${s.id}?groupId=${group.id}`, 'DELETE'), 'Jadwal dihapus.') }}><Trash2 /></Button>
          </>}
        </div>)}
      </div>}
    </CardContent>
    {dialog && <ScheduleDialog group={group} initial={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} />}
  </Card>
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
        {current && <SchedulesCard group={current} admin={admin} />}
        {admin && <Card className="gap-0 py-0">
          <CardContent className="flex flex-wrap items-center gap-2 py-4">
            <Button asChild variant="outline" size="sm"><Link to="/admin/impor"><ClipboardPaste />Impor kontak dari spreadsheet</Link></Button>
            <p className="text-xs text-muted-foreground">Tempel daftar nama dan nomor di Impor &amp; ekspor → Impor kontak.</p>
          </CardContent>
        </Card>}
      </div>
    </div>
    {editor && <ContactSheet editor={editor} groups={groups} onClose={() => setEditor(null)} />}
    {groupDialog && <GroupDialog initial={groupDialog.initial} onClose={() => setGroupDialog(null)} />}
    {deleteGroup && <DeleteGroupDialog group={deleteGroup} onClose={() => setDeleteGroup(null)} />}
  </div>
}
