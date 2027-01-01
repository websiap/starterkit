/** @jsxImportSource react */
// The bank accounts page (the prototype's app-pengaturan.html "Akun & metode pembayaran"): the manual-transfer bank
// accounts donors pay to (INVENTORY 6.1). Duitku arrives here with PLAN phase 4.
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { PaymentAccount } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'

const KEY = ['/api/admin/rekening']

function AccountDialog({ account, onClose }: { account: PaymentAccount | null; onClose: () => void }) {
  const client = useQueryClient()
  const [label, setLabel] = useState(account?.label ?? '')
  const [number, setNumber] = useState(account?.number ?? '')
  const [holder, setHolder] = useState(account?.holder ?? '')
  const [active, setActive] = useState(account?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await request<{ accounts: PaymentAccount[] }>(KEY[0]! + (account ? `/${account.id}` : ''), account ? 'PUT' : 'POST', { label, number, holder, active })
      toast.success(account ? 'Rekening disimpan.' : 'Rekening ditambahkan.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent>
      <DialogHeader><DialogTitle>{account ? 'Ubah rekening' : 'Tambah rekening'}</DialogTitle></DialogHeader>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-2"><Label htmlFor="pa-label">Bank / label</Label>
          <Input id="pa-label" value={label} onChange={event => setLabel(event.target.value)} placeholder="BCA" maxLength={60} required /></div>
        <div className="grid gap-2"><Label htmlFor="pa-number">Nomor rekening</Label>
          <Input id="pa-number" value={number} onChange={event => setNumber(event.target.value)} placeholder="123 456 7890" maxLength={40} required /></div>
        <div className="grid gap-2"><Label htmlFor="pa-holder">Atas nama</Label>
          <Input id="pa-holder" value={holder} onChange={event => setHolder(event.target.value)} maxLength={120} required /></div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onCheckedChange={checked => setActive(checked === true)} /> Aktif — bisa dipilih donatur</label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export default function Pembayaran() {
  const { data, error, isLoading } = useQuery<{ accounts: PaymentAccount[] }>({ queryKey: KEY })
  const client = useQueryClient()
  const [editing, setEditing] = useState<PaymentAccount | null | undefined>(undefined)
  const [removing, setRemoving] = useState<PaymentAccount | null>(null)
  const accounts = data?.accounts ?? []
  async function remove() {
    if (!removing) return
    try {
      await request(KEY[0]! + `/${removing.id}`, 'DELETE')
      toast.success('Rekening dihapus.')
      void client.invalidateQueries({ queryKey: KEY })
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal.') }
    setRemoving(null)
  }
  return <div className="grid min-w-0 gap-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Pembayaran</h1>
        <p className="text-sm text-muted-foreground">Rekening transfer bank yang bisa dipilih donatur. Perubahan hanya berlaku untuk donasi baru.</p>
      </div>
      <Button onClick={() => setEditing(null)}><Plus />Tambah rekening</Button>
    </div>
    {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
    <Card className="min-w-0"><CardContent className={accounts.length ? 'max-sm:p-0' : undefined}>
      {isLoading && <div className="grid gap-2">{[0, 1].map(index => <Skeleton key={index} className="h-12 w-full" />)}</div>}
      {!isLoading && !accounts.length && <p className="text-sm text-muted-foreground">Belum ada rekening. Tambahkan satu agar donatur bisa transfer bank.</p>}
      {!!accounts.length && <>
        <ul role="list" className="divide-y sm:hidden">
          {accounts.map(account => <li key={account.id} className="space-y-2.5 p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 flex-1 break-words font-medium leading-snug">{account.label}</p>
              <Badge className="shrink-0" variant={account.active ? 'success' : 'outline'}>{account.active ? 'Aktif' : 'Nonaktif'}</Badge>
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground">Nomor rekening</p>
              <p className="break-all font-mono text-base font-medium tracking-tight tabular-nums">{account.number}</p>
            </div>
            <p className="break-words text-sm text-muted-foreground">{account.holder}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => setEditing(account)}>Ubah</Button>
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(account)}>Hapus</Button>
            </div>
          </li>)}
        </ul>
        <div className="hidden sm:block">
          <Table>
            <TableHeader><TableRow><TableHead>Bank</TableHead><TableHead>Nomor rekening</TableHead><TableHead>Atas nama</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {accounts.map(account => <TableRow key={account.id}>
                <TableCell className="font-medium">{account.label}</TableCell>
                <TableCell className="font-mono">{account.number}</TableCell>
                <TableCell>{account.holder}</TableCell>
                <TableCell><Badge variant={account.active ? 'success' : 'outline'}>{account.active ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <Button variant="outline" size="sm" onClick={() => setEditing(account)}>Ubah</Button>{' '}
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(account)}>Hapus</Button>
                </TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </div>
      </>}
    </CardContent></Card>
    {editing !== undefined && <AccountDialog account={editing} onClose={() => setEditing(undefined)} />}
    <ConfirmDialog open={removing !== null} title={`Hapus ${removing?.label ?? ''}?`}
      description="Donasi yang sudah memakai rekening ini tetap menunjukkan rekening saat itu. Alokasi kode unik yang masih aktif ikut hilang."
      confirmLabel="Hapus" onConfirm={() => { void remove() }} onOpenChange={open => { if (!open) setRemoving(null) }} />
  </div>
}
