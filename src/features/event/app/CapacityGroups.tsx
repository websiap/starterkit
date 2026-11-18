/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import type { CapacityGroupInput, CapacityGroupSummary, TicketCategory } from '../contract'
import { EventWorkspace, useEvent } from './EventWorkspace'
import { errorMessage, formatDay, formatTime, useCanManage } from './format'
import { CountInput } from './money'

type Groups = { date: { id: number; starts_at: string } | null; groups: CapacityGroupSummary[] }

/** `/app/acara/:id/kuota` (SPEC: "Kuota bersama"): one capacity per date shared by several tickets. */
export default function CapacityGroupsPage() {
  return <EventWorkspace><CapacityGroups /></EventWorkspace>
}

function CapacityGroups() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data, error } = useQuery<Groups>({ queryKey: [`/api/acara/${event.id}/kuota`] })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const [editing, setEditing] = useState<CapacityGroupSummary | 'new' | null>(null)
  const [removing, setRemoving] = useState<CapacityGroupSummary | null>(null)
  const tickets = categories?.flatMap((c) => c.tickets) ?? []
  const names = new Map(tickets.map((t) => [t.id, t.name]))
  const add = canManage && <Button onClick={() => setEditing('new')}><Plus />Buat kuota</Button>

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Kuota bersama</h2>
        <p className="text-sm text-muted-foreground">Satu kapasitas untuk beberapa tiket sekaligus, berlaku per tanggal. Contoh: 100 kursi untuk tiket Reguler dan Pelajar bersama.</p></div>
      {data && data.groups.length > 0 && add}
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    {data?.groups.length === 0 && <EmptyState icon={Layers} title="Belum ada kuota bersama" description="Batasi jumlah gabungan beberapa tiket, tanpa membatasi tiap tiket sendiri-sendiri." action={add} />}
    {data && data.groups.length > 0 && <>
      {data.date && event.kind === 'recurring' && <p className="text-sm text-muted-foreground">Pemakaian untuk jadwal {formatDay(data.date.starts_at, event.timezone)}, {formatTime(data.date.starts_at, event.timezone)}.</p>}
      <ul className="grid gap-4 md:grid-cols-2">{data.groups.map((group) => {
        const share = group.capacity ? Math.min(1, group.used / group.capacity) : 1
        return <li key={group.id} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-medium">{group.name}</p>
              <p className="text-sm text-muted-foreground">{group.ticket_ids.map((id) => names.get(id) ?? 'Tiket dihapus').join(', ')}</p></div>
            <div className="flex items-center gap-1">
              <Badge variant={group.active ? 'success' : 'secondary'}>{group.active ? 'Aktif' : 'Hanya pantau'}</Badge>
              {canManage && <RowActions label={`Aksi untuk ${group.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(group) }]}
                danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(group) }]} />}
            </div>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} /></div>
          <p className="text-sm tabular-nums text-muted-foreground">{group.used} dari {group.capacity} terpakai{event.kind === 'recurring' ? ' (per tanggal)' : ''}</p>
        </li>
      })}</ul>
    </>}
    {editing && <GroupDialog eventId={event.id} group={editing === 'new' ? null : editing} tickets={tickets} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus kuota “${removing?.name ?? ''}”?`} description="Tiketnya tetap dijual dengan batas masing-masing."
      onConfirm={async () => { if (removing) { await request(`/api/admin/acara/${event.id}/kuota/${removing.id}`, 'DELETE'); toast.success('Kuota dihapus.') } }} />
  </div>
}

function GroupDialog({ eventId, group, tickets, onClose }: { eventId: number; group: CapacityGroupSummary | null; tickets: { id: number; name: string }[]; onClose: () => void }) {
  const [form, setForm] = useState<{ name: string; capacity: number | null; active: boolean; ticket_ids: number[] }>(group
    ? { name: group.name, capacity: group.capacity, active: group.active, ticket_ids: group.ticket_ids }
    : { name: '', capacity: null, active: true, ticket_ids: [] })
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (form.capacity === null) return toast.error('Isi kapasitas.')
    if (!form.ticket_ids.length) return toast.error('Pilih setidaknya satu tiket.')
    setBusy(true)
    try {
      const body: CapacityGroupInput = { ...form, capacity: form.capacity }
      await request(group ? `/api/admin/acara/${eventId}/kuota/${group.id}` : `/api/admin/acara/${eventId}/kuota`, group ? 'PUT' : 'POST', body)
      toast.success('Kuota disimpan.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>{group ? 'Ubah kuota bersama' : 'Kuota bersama baru'}</DialogTitle>
          <DialogDescription>Tiket yang dipilih berbagi kapasitas ini di setiap tanggal, di samping batas masing-masing.</DialogDescription></DialogHeader>
        <div className="space-y-2"><Label htmlFor="group-name">Nama</Label><Input id="group-name" required autoFocus maxLength={80} placeholder="Kursi aula" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="group-capacity">Kapasitas</Label><CountInput id="group-capacity" className="w-32" value={form.capacity} onChange={(v) => setForm({ ...form, capacity: v })} /></div>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Tiket</legend>
          {tickets.length === 0 && <p className="text-sm text-muted-foreground">Belum ada tiket.</p>}
          {tickets.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm"><Checkbox checked={form.ticket_ids.includes(t.id)}
            onCheckedChange={(v) => setForm({ ...form, ticket_ids: v === true ? [...form.ticket_ids, t.id] : form.ticket_ids.filter((id) => id !== t.id) })} />{t.name}</label>)}
        </fieldset>
        <label className="flex items-start justify-between gap-4">
          <span><span className="block text-sm font-medium">Aktif</span><span className="block text-sm text-muted-foreground">Menghentikan penjualan saat penuh. Matikan untuk hanya memantau jumlahnya.</span></span>
          <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} />
        </label>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
