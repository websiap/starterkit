/** @jsxImportSource react */
// "Penugasan CS" (DESIGN §3 `campaign_cs`, INVENTORY 4.3), as in the prototype: a table of CS | Bobot | Ditugaskan |
// Boleh tandai lunas with an Ubah action per row. The pick itself happens in the donation transaction (phase 3);
// `assigned` counts what each member has taken so far. "Boleh tandai lunas" is the member's capability, set on the
// member record — shown here, changed at Anggota.
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import type { CampaignCs, CampaignCsPage } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

const TEAM = (id: number) => `/api/admin/kampanye/${id}/cs`

/** The CS section of a campaign workspace: header row, then the team table, as in the prototype. */
export function CampaignCs({ campaignId }: { campaignId: number }) {
  const client = useQueryClient()
  const { data, isLoading, error } = useQuery<CampaignCsPage>({ queryKey: [TEAM(campaignId)] })
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<CampaignCs | null>(null)
  const [removing, setRemoving] = useState<CampaignCs | null>(null)

  async function change(userId: number, weight: number | null, done: string) {
    const team = await request<CampaignCsPage>(TEAM(campaignId), 'PUT', { userId, weight })
    client.setQueryData([TEAM(campaignId)], team)
    toast.success(done)
  }

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-40" /></div>
  if (error || !data) return <p className="text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Penugasan CS</h2>
        <p className="text-sm text-muted-foreground">Donasi baru dibagi ke CS menurut bobot. CS hanya melihat donasi yang ditugaskan kepadanya.</p>
      </div>
      <Button variant="outline" disabled={!data.eligible.length} onClick={() => setAdding(true)}>
        <UserPlus />Tambah CS
      </Button>
    </div>
    {!data.eligible.length && <p className="text-xs text-muted-foreground">Semua CS yang aktif sudah ditugaskan di kampanye ini. Jadikan anggota lain CS di halaman Anggota untuk menambahnya.</p>}
    {!data.members.length && <p className="text-sm text-muted-foreground">Belum ada CS yang ditugaskan. Tanpa tim, donasi kampanye ini tidak punya penanggung jawab.</p>}
      {data.members.length > 0 && <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead><tr className="border-b bg-muted/50 text-left text-muted-foreground">
            <th className="px-3 py-2 font-medium">CS</th><th className="px-3 py-2 font-medium">Bobot</th>
            <th className="px-3 py-2 font-medium">Ditugaskan</th><th className="px-3 py-2 font-medium">Boleh tandai lunas</th>
            <th className="px-3 py-2" /></tr></thead>
          <tbody>
            {data.members.map(member => <tr key={member.userId} className="border-b last:border-b-0">
              <td className="px-3 py-2">{member.name}</td>
              <td className="px-3 py-2 tabular-nums">{member.weight}</td>
              <td className="px-3 py-2 tabular-nums">{member.assigned}</td>
              <td className="px-3 py-2">{member.canMarkPaid ? <Badge variant="success">Ya</Badge> : <Badge variant="outline">Tidak</Badge>}</td>
              <td className="px-3 py-2 text-right">
                <Button variant="ghost" size="sm" onClick={() => setEditing(member)}>Ubah</Button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">Bobot</Badge> 3 berarti tiga kali lipat tugas dibanding bobot 1. Perbandingan yang penting, bukan angkanya.
      </p>
    {adding && <WeightDialog title="Tambah CS" description="Pilih CS yang aktif dan beri bobotnya."
      submit="Tugaskan" eligible={data.eligible} onClose={() => setAdding(false)}
      onSubmit={async data => { await change(Number(data.get('userId')), Number(data.get('weight')), 'CS ditugaskan.'); setAdding(false) }} />}
    {editing && <EditMemberDialog member={editing} onClose={() => setEditing(null)}
      onRemove={() => { setRemoving(editing); setEditing(null) }}
      onSave={async weight => { await change(editing.userId, weight, 'Bobot disimpan.'); setEditing(null) }} />}
    {removing && <ConfirmDialog open onOpenChange={() => setRemoving(null)} destructive title={`Keluarkan ${removing.name} dari kampanye ini?`}
      description="Donasi yang sudah ditugaskan kepadanya tetap miliknya." confirmLabel="Keluarkan"
      onConfirm={() => change(removing.userId, null, 'CS dikeluarkan dari kampanye.')} />}
  </div>
}

/** Edits one member's weight; the destructive way out sits in the footer, as the prototype's sheet does. */
function EditMemberDialog({ member, onClose, onRemove, onSave }: {
  member: CampaignCs; onClose: () => void; onRemove: () => void; onSave: (weight: number) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    const data = new FormData(event.currentTarget)
    try { await onSave(Number(data.get('weight'))) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="grid gap-4">
        <DialogHeader><DialogTitle>Ubah {member.name}</DialogTitle>
          <DialogDescription>Perbandingan bobot menentukan pembagian donasi berikutnya.</DialogDescription></DialogHeader>
        <fieldset disabled={busy} className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="cs-weight">Bobot</Label>
            <Input id="cs-weight" name="weight" type="number" min={1} max={1000} step={1} defaultValue={member.weight} required inputMode="numeric" />
            <p className="text-xs text-muted-foreground">Angka bulat 1–1000.</p>
          </div>
        </fieldset>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={onRemove}>Keluarkan dari kampanye…</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** Picks a CS member (when adding) and a weight. */
function WeightDialog({ title, description, submit, eligible, onClose, onSubmit }: {
  title: string; description: string; submit: string
  eligible: { userId: number; name: string }[]
  onClose: () => void
  onSubmit: (data: FormData) => Promise<void>
}) {
  return <FormDialog title={title} description={description} submit={submit} busyLabel="Menyimpan…" onClose={onClose} onSubmit={onSubmit}>
    {eligible.length > 0 && <div className="space-y-2">
      <Label htmlFor="cs-user">CS</Label>
      <Select name="userId" required>
        <SelectTrigger id="cs-user" className="w-full"><SelectValue placeholder="Pilih CS" /></SelectTrigger>
        <SelectContent>
          {eligible.map(member => <SelectItem key={member.userId} value={String(member.userId)}>{member.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>}
    <div className="space-y-2">
      <Label htmlFor="cs-weight">Bobot</Label>
      <Input id="cs-weight" name="weight" type="number" min={1} max={1000} step={1} defaultValue={1} required inputMode="numeric" />
      <p className="text-xs text-muted-foreground">Angka bulat 1–1000.</p>
    </div>
  </FormDialog>
}
