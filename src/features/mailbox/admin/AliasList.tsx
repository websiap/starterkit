/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AtSign, Copy, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AliasInfo, AliasList as Aliases } from '@/features/mailbox/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

/** `/admin/aliases`: the addresses that receive mail. Only admins manage them (the inbox filters by them for everyone). */
export default function AliasList() {
  const { data, error } = useQuery<Aliases>({ queryKey: ['/api/mailbox/aliases'] })
  const [creating, setCreating] = useState(false)
  const [removing, setRemoving] = useState<AliasInfo | null>(null)

  async function change(alias: AliasInfo, patch: { enabled?: boolean; label?: string }) {
    try { await request(`/api/mailbox/aliases/${alias.id}`, 'PATCH', patch) } catch (failure) { toast.error((failure as Error).message) }
  }
  const copy = (alias: AliasInfo) => navigator.clipboard.writeText(alias.address).then(() => toast.success('Alamat disalin.'), () => toast.error('Tidak bisa menyalin.'))

  return <div className="space-y-6">
    <PageHeader title="Alamat" description="Alamat email yang menerima surat. Surat ke alamat yang dimatikan ditolak. Alamat baru juga dibuat otomatis saat surat pertama masuk, bila catch-all menyala."
      actions={<Button onClick={() => setCreating(true)} disabled={!data?.domain}><Plus />Alamat baru</Button>} />

    {data && !data.domain && <Alert><AlertDescription>
      Domain surat belum diatur, jadi surat ke domain ini ditolak. Isi di <Link className="underline" to="/admin/settings">pengaturan</Link>.
    </AlertDescription></Alert>}
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    {!data && !error && <Skeleton className="h-40 w-full" />}
    {data && !data.items.length && <EmptyState icon={AtSign} title="Belum ada alamat" description="Buat alamat, atau biarkan alamat baru dibuat otomatis saat surat pertama masuk (jika admin mengaktifkannya)."
      action={data.domain ? <Button onClick={() => setCreating(true)}><Plus />Alamat baru</Button> : undefined} />}
    {data && data.items.length > 0 && <div className="rounded-lg border">
      <Table>
        <TableHeader><TableRow>
          <TableHead>Alamat</TableHead><TableHead>Surat</TableHead><TableHead>Aktif</TableHead><TableHead className="w-24" />
        </TableRow></TableHeader>
        <TableBody>
          {data.items.map(alias => <TableRow key={alias.id}>
            <TableCell className="max-w-72">
              <div className="truncate font-medium">{alias.address}{alias.is_auto && <Badge variant="secondary" className="ml-2">otomatis</Badge>}</div>
              {(alias.label || alias.note) && <div className="truncate text-xs text-muted-foreground">{[alias.label, alias.note].filter(Boolean).join(' · ')}</div>}
            </TableCell>
            <TableCell>{alias.email_count > 0 ? <a className="hover:underline" href={`/app/mail/alias/${alias.id}`}>{alias.email_count}</a> : <span className="text-muted-foreground">0</span>}</TableCell>
            <TableCell><Switch checked={alias.is_enabled} onCheckedChange={enabled => change(alias, { enabled })} aria-label={`Aktifkan ${alias.address}`} /></TableCell>
            <TableCell className="text-right">
              <Button variant="ghost" size="icon-sm" onClick={() => copy(alias)} aria-label={`Salin ${alias.address}`}><Copy /></Button>
              <Button variant="ghost" size="icon-sm" className="text-destructive" onClick={() => setRemoving(alias)} aria-label={`Hapus ${alias.address}`}><Trash2 /></Button>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>}

    {data?.domain && <CreateAlias open={creating} onOpenChange={setCreating} domain={data.domain} />}
    <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${removing?.address ?? ''}?`}
      description={removing?.email_count ? `${removing.email_count} surat di alamat ini ikut dihapus permanen, beserta lampirannya.` : 'Surat yang masuk lagi ke alamat ini akan ditolak atau, jika penerimaan otomatis aktif, membuat alamat baru.'}
      onConfirm={async () => { if (removing) { await request(`/api/mailbox/aliases/${removing.id}`, 'DELETE'); toast.success('Alamat dihapus.') } }} />
  </div>
}

function CreateAlias({ open, onOpenChange, domain }: { open: boolean; onOpenChange: (open: boolean) => void; domain: string }) {
  const [local, setLocal] = useState('')
  const [label, setLabel] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await request('/api/mailbox/aliases', 'POST', { local_part: local, label, note })
      toast.success('Alamat dibuat.')
      setLocal(''); setLabel(''); setNote('')
      onOpenChange(false)
    } catch (failure) { setProblem((failure as Error).message) } finally { setBusy(false) }
  }

  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next) }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>Alamat baru</DialogTitle><DialogDescription>Huruf kecil, angka, titik, minus, dan garis bawah.</DialogDescription></DialogHeader>
        {problem && <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>}
        <div className="space-y-2">
          <Label htmlFor="alias-local">Alamat</Label>
          <div className="flex items-center gap-2"><Input id="alias-local" value={local} onChange={event => setLocal(event.target.value)} required maxLength={64} autoFocus autoComplete="off" /><span className="text-sm text-muted-foreground">@{domain}</span></div>
        </div>
        <div className="space-y-2"><Label htmlFor="alias-label">Label (opsional)</Label><Input id="alias-label" value={label} onChange={event => setLabel(event.target.value)} maxLength={60} placeholder="Belanja online" /></div>
        <div className="space-y-2"><Label htmlFor="alias-note">Catatan (opsional)</Label><Input id="alias-note" value={note} onChange={event => setNote(event.target.value)} maxLength={300} /></div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Batal</Button><Button type="submit" disabled={busy || !local.trim()}>Buat</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
