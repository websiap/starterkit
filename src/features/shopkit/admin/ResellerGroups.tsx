/** @jsxImportSource react */
// Pelanggan > Reseller (`/admin/reseller/list`): groups with a name and notes. Members are set on the customer form;
// prices per group on the product form's Reseller tab.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { RESELLER_LIMITS, type ResellerGroup } from '@/features/shopkit/customer'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { RESELLER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/resellers'

export default function ResellerGroups() {
  const [params, setParams] = useSearchParams()
  const { data: groups } = useQuery<ResellerGroup[]>({ queryKey: [API] })
  const [editing, setEditing] = useState<ResellerGroup | 'new' | null>(params.get('new') ? 'new' : null)
  const [deleting, setDeleting] = useState<ResellerGroup | null>(null)
  const close = () => { setEditing(null); if (params.get('new')) setParams({}, { replace: true }) }
  return <div className="space-y-6">
    <PageHeader title="Reseller" description="Grup reseller mendapat harga khusus. Atur anggotanya di form pelanggan, harganya di tab Reseller pada produk."
      actions={<Button onClick={() => setEditing('new')}><Plus />Tambah Grup</Button>} />
    <SectionNav links={RESELLER_LINKS} label="Menu reseller" />
    {groups && groups.length === 0 && <EmptyState title="Belum ada grup reseller" description="Buat grup, misalnya Agen atau Reseller, lalu masukkan pelanggan ke dalamnya." />}
    {groups && groups.length > 0 && <ul className="divide-y rounded-xl border bg-card">
      {groups.map((g) => <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1"><p className="font-medium">{g.name}</p>{g.notes && <p className="text-sm text-muted-foreground">{g.notes}</p>}</div>
        <span className="text-sm text-muted-foreground">{g.members} anggota</span>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${g.name}`} onClick={() => setEditing(g)}><Pencil /></Button>
        <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Hapus ${g.name}`} onClick={() => setDeleting(g)}><Trash2 /></Button>
      </li>)}
    </ul>}
    {editing && <GroupForm group={editing === 'new' ? null : editing} onClose={close} />}
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive confirmLabel="Hapus"
      title={`Hapus grup ${deleting?.name ?? ''}?`}
      description={deleting ? [
        'Anggotanya kembali menjadi pelanggan biasa dan harga reseller grup ini dihapus dari semua produk.',
        deleting.inPointsFor && 'Grup ini sedang dipilih di Poin Loyalitas > Siapa yang mendapat poin.',
        deleting.onlyPointsGroup && 'Ini satu-satunya grup yang dipilih, sehingga setelah dihapus tidak ada pelanggan yang mendapat poin.',
      ].filter(Boolean).join(' ') : ''}
      onConfirm={async () => { await request(`${API}/${deleting!.id}`, 'DELETE'); toast.success('Grup dihapus.') }} />
  </div>
}

function GroupForm({ group, onClose }: { group: ResellerGroup | null; onClose: () => void }) {
  const [name, setName] = useState(group?.name ?? '')
  const [notes, setNotes] = useState(group?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setErrors({})
    try {
      await request(group ? `${API}/${group.id}` : API, group ? 'PUT' : 'POST', { name, notes })
      toast.success(group ? 'Grup disimpan.' : 'Grup ditambahkan.'); onClose()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields); else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan grup.')
    } finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={group ? 'Edit Grup Reseller' : 'Tambah Grup Reseller'}
    dirty={name !== (group?.name ?? '') || notes !== (group?.notes ?? '')} busy={busy} onSubmit={() => void save()}>
    <div className="space-y-1.5"><Label htmlFor="group-name">Nama grup</Label>
      <Input id="group-name" autoFocus maxLength={RESELLER_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
      {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}</div>
    <div className="space-y-1.5"><Label htmlFor="group-notes">Catatan</Label>
      <Textarea id="group-notes" rows={3} maxLength={RESELLER_LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
      {errors.notes && <p className="text-sm text-destructive">{errors.notes}</p>}</div>
  </FormSheet>
}
