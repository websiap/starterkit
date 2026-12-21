/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Contact, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CLIENT_LIMITS, type Client, type ClientInput } from '@/features/sites/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'

// SPEC section 11: clients, the people or organisations sites belong to. A site's client is set on the site page; the
// site list filters by it, and client reports (0.4) are made per client.

export default function ClientsPage() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<Client[]>({ queryKey: ['/api/clients'], enabled: admin })
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const [removing, setRemoving] = useState<Client | null>(null)

  const menu = (client: Client) => <RowActions label={`Aksi untuk ${client.name}`}
    actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(client) }]}
    danger={[{ label: 'Hapus klien', icon: Trash2, onSelect: () => setRemoving(client) }]} />
  const sites = (client: Client) => client.sites
    ? <Link to="/app/sites" className="hover:text-primary hover:underline">{client.sites} situs</Link>
    : <span className="text-muted-foreground">Belum ada situs</span>

  const add = <Button onClick={() => setEditing('new')}><Plus />Tambah klien</Button>
  return <div className="space-y-6">
    <PageHeader title="Klien" actions={admin && !!data?.length && add}
      description="Pemilik situs yang Anda rawat. Pilih klien sebuah situs di halaman situsnya; daftar situs bisa disaring per klien." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {admin && !data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat klien…</p>}
    {!admin && <EmptyState icon={Contact} title="Belum ada klien" description="Hanya admin yang mengelola klien." />}
    {data?.length === 0 && <EmptyState icon={Contact} title="Belum ada klien"
      description="Catat klien Anda, lalu hubungkan situs-situsnya untuk menyaring daftar situs dan membuat laporan bulanan." action={add} />}

    {!!data?.length && <>
      <div className="hidden rounded-xl border bg-card md:block">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Klien</TableHead><TableHead>Email</TableHead><TableHead>Situs</TableHead><TableHead>Catatan</TableHead>
            <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.map(client => <TableRow key={client.id}>
            <TableCell className="max-w-64 truncate font-medium" title={client.name}>{client.name}</TableCell>
            <TableCell className="max-w-64 truncate">{client.email || <span className="text-muted-foreground">-</span>}</TableCell>
            <TableCell>{sites(client)}</TableCell>
            <TableCell className="max-w-80 truncate text-muted-foreground" title={client.notes}>{client.notes || '-'}</TableCell>
            <TableCell>{menu(client)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>
      <div className="space-y-2 md:hidden">{data.map(client => <div key={client.id} className="flex items-start justify-between gap-2 rounded-xl border bg-card p-3">
        <div className="min-w-0 space-y-0.5 text-sm">
          <span className="block font-medium break-words">{client.name}</span>
          {client.email && <span className="block break-all text-muted-foreground">{client.email}</span>}
          <span className="block text-xs">{sites(client)}</span>
        </div>
        {menu(client)}
      </div>)}</div>
    </>}

    {editing && <ClientDialog client={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)}
      onDone={(message) => { setEditing(null); toast.success(message) }} />}
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus klien ${removing?.name ?? ''}?`}
      description={removing?.sites ? `${removing.sites} situsnya tetap ada, tanpa klien.` : 'Klien ini belum punya situs.'}
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/clients/${removing.id}`, 'DELETE')
        toast.success(`${removing.name} dihapus.`)
      }} />
  </div>
}

/** Tambah klien and Ubah klien: `client` is the one being changed; none makes a new one. */
function ClientDialog({ client, onClose, onDone }: { client?: Client; onClose: () => void; onDone: (message: string) => void }) {
  return <FormDialog title={client ? 'Ubah klien' : 'Tambah klien'} submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    description="Email dipakai untuk mengirim laporan bulanan. Boleh dikosongkan."
    onSubmit={async (data) => {
      const body: ClientInput = { name: String(data.get('name') ?? '').trim(), email: String(data.get('email') ?? '').trim(), notes: String(data.get('notes') ?? '') }
      if (client) await request(`/api/clients/${client.id}`, 'PUT', body)
      else await request('/api/clients', 'POST', body)
      onDone(client ? 'Klien disimpan.' : 'Klien ditambahkan.')
    }}>
    <div className="grid gap-2">
      <Label htmlFor="client-name">Nama</Label>
      <Input id="client-name" name="name" required maxLength={CLIENT_LIMITS.name} defaultValue={client?.name} placeholder="mis. CV Batik Sekar" autoComplete="off" autoFocus />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="client-email">Email</Label>
      <Input id="client-email" name="email" type="email" maxLength={CLIENT_LIMITS.email} defaultValue={client?.email} placeholder="nama@contoh.com" autoComplete="off" />
    </div>
    <div className="grid gap-2">
      <Label htmlFor="client-notes">Catatan</Label>
      <Textarea id="client-notes" name="notes" rows={3} maxLength={CLIENT_LIMITS.notes} defaultValue={client?.notes} />
    </div>
  </FormDialog>
}
