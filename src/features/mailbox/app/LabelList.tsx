/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { LabelStat } from '@/features/mailbox/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#9333ea', '#0891b2', '#64748b']

/** `/app/labels`: the caller's own labels. An admin's labels on other accounts' mail stay the admin's. */
export default function LabelList() {
  const { data, error } = useQuery<LabelStat[]>({ queryKey: ['/api/mailbox/labels'] })
  const [editing, setEditing] = useState<LabelStat | 'new' | null>(null)
  const [removing, setRemoving] = useState<LabelStat | null>(null)

  return <div className="space-y-6">
    <PageHeader title="Label" description="Pengelompokan email untuk semua pengguna: label yang dibuat dan dipasang terlihat oleh semua akun."
      actions={<Button onClick={() => setEditing('new')}><Plus />Label baru</Button>} back={{ to: '/app/mail', label: 'Email' }} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-32 w-full" />}
    {data && !data.length && <EmptyState icon={Tag} title="Belum ada label" description="Buat label, lalu beri label pada email dari daftar atau panel baca."
      action={<Button onClick={() => setEditing('new')}><Plus />Label baru</Button>} />}
    {data && data.length > 0 && <ul className="divide-y rounded-lg border">
      {data.map(label => <li key={label.id} className="flex items-center gap-3 px-4 py-3">
        <span className="size-3 shrink-0 rounded-full" style={{ background: label.color }} />
        <span className="min-w-0 flex-1 truncate font-medium">{label.name}</span>
        <Link className="text-sm text-muted-foreground hover:underline" to={`/app/mail/label/${label.id}`}>{label.email_count} email</Link>
        <Button variant="ghost" size="icon-sm" onClick={() => setEditing(label)} aria-label={`Ubah ${label.name}`}><Pencil /></Button>
        <Button variant="ghost" size="icon-sm" className="text-destructive" onClick={() => setRemoving(label)} aria-label={`Hapus ${label.name}`}><Trash2 /></Button>
      </li>)}
    </ul>}
    <LabelForm key={editing === null ? 'closed' : editing === 'new' ? 'new' : editing.id} label={editing} onClose={() => setEditing(null)} />
    <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus label “${removing?.name ?? ''}”?`} description="Label dilepas dari semua email. Emailnya sendiri tidak dihapus."
      onConfirm={async () => { if (removing) { await request(`/api/mailbox/labels/${removing.id}`, 'DELETE'); toast.success('Label dihapus.') } }} />
  </div>
}

function LabelForm({ label, onClose }: { label: LabelStat | 'new' | null; onClose: () => void }) {
  const existing = label !== null && label !== 'new' ? label : null
  const [name, setName] = useState(existing?.name ?? '')
  const [color, setColor] = useState(existing?.color ?? COLORS[0]!)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await request(existing ? `/api/mailbox/labels/${existing.id}` : '/api/mailbox/labels', existing ? 'PATCH' : 'POST', { name, color })
      toast.success(existing ? 'Label disimpan.' : 'Label dibuat.')
      onClose()
    } catch (failure) { setProblem((failure as Error).message) } finally { setBusy(false) }
  }

  return <Dialog open={label !== null} onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>{existing ? 'Ubah label' : 'Label baru'}</DialogTitle><DialogDescription>Nama hingga 40 karakter. Nama yang sama dengan label lain tidak bisa dipakai.</DialogDescription></DialogHeader>
        {problem && <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>}
        <div className="space-y-2"><Label htmlFor="label-name">Nama</Label><Input id="label-name" value={name} onChange={event => setName(event.target.value)} required maxLength={40} autoFocus autoComplete="off" /></div>
        <div className="space-y-2"><Label>Warna</Label>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Warna">
            {COLORS.map(value => <button key={value} type="button" role="radio" aria-checked={color === value} aria-label={value} onClick={() => setColor(value)}
              className="size-7 rounded-full border-2 border-transparent aria-checked:border-foreground" style={{ background: value }} />)}
          </div>
        </div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy || !name.trim()}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
