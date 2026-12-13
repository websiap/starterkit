/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AppMeta, Connection } from '@/features/flowkit/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'

export default function ConnectionsPage() {
  const { data, isLoading } = useQuery<{ connections: Connection[] }>({ queryKey: ['/api/flowkit/connections'] })
  const { data: catalog } = useQuery<{ apps: AppMeta[] }>({ queryKey: ['/api/flowkit/catalog'] })

  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [appKey, setAppKey] = useState('http')
  const [credJson, setCredJson] = useState('{\n  "token": ""\n}')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Connection | null>(null)

  const connections = data?.connections ?? []
  const apps = catalog?.apps ?? []

  async function save() {
    let credentials: Record<string, unknown>
    try {
      credentials = JSON.parse(credJson) as Record<string, unknown>
      if (typeof credentials !== 'object' || !credentials || Array.isArray(credentials)) {
        throw new Error('Kredensial harus berupa objek JSON.')
      }
    } catch {
      toast.error('Kredensial harus berupa objek JSON yang valid.')
      return
    }
    setBusy(true)
    try {
      await request('/api/flowkit/connections', 'POST', { name: name.trim(), app_key: appKey, credentials })
      setOpen(false)
      setName('')
      setCredJson('{\n  "token": ""\n}')
      toast.success('Koneksi tersimpan terenkripsi.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan koneksi.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(conn: Connection) {
    await request(`/api/flowkit/connections/${conn.id}`, 'DELETE')
    toast.success('Koneksi dihapus.')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Koneksi Aplikasi"
        description="Simpan token API atau rahasia layanan pihak ketiga secara terenkripsi AES-GCM."
        actions={<Button onClick={() => setOpen(true)}><Plus className="size-4" />Tambah koneksi</Button>}
      />

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg border bg-muted/40" />
      ) : connections.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="Belum ada koneksi tersimpan"
          description="Kredensial disimpan terenkripsi dengan SETTINGS_KEY dan tidak pernah ditampilkan ulang ke browser."
          action={<Button onClick={() => setOpen(true)}><Plus className="size-4" />Tambah koneksi</Button>}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Aplikasi</TableHead>
                <TableHead>Kredensial (Tersamar)</TableHead>
                <TableHead>Diperbarui</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {connections.map(conn => {
                const masked = (conn.meta?.masked ?? {}) as Record<string, string>
                return (
                  <TableRow key={conn.id}>
                    <TableCell className="font-medium">{conn.name}</TableCell>
                    <TableCell><Badge variant="outline">{conn.app_key}</Badge></TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {Object.entries(masked).map(([k, v]) => `${k}: ${v}`).join(', ') || 'Terenkripsi'}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{date.format(new Date(conn.updated_at))}</TableCell>
                    <TableCell>
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemoving(conn)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title="Tambah koneksi baru"
        description="Nilai kredensial langsung dienkripsi di server dan hanya ringkasan tersamarnya yang ditampilkan."
        dirty={Boolean(name.trim())}
        busy={busy}
        onSubmit={() => void save()}
        submitLabel="Simpan koneksi"
      >
        <div className="space-y-2">
          <Label htmlFor="conn-name">Nama koneksi</Label>
          <Input id="conn-name" placeholder="Contoh: API Toko Produksi" value={name} onChange={e => setName(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>Aplikasi</Label>
          <Select value={appKey} onValueChange={setAppKey}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {apps.map(a => <SelectItem key={a.key} value={a.key}>{a.name} ({a.key})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="conn-json">Kredensial (JSON)</Label>
          <Textarea id="conn-json" rows={6} className="font-mono text-xs" value={credJson} onChange={e => setCredJson(e.target.value)} />
        </div>
      </FormSheet>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null) }}
        destructive
        confirmLabel="Hapus koneksi"
        title={`Hapus koneksi “${removing?.name ?? ''}”?`}
        description="Langkah alur yang masih memakai koneksi ini perlu dipilih ulang koneksinya."
        onConfirm={() => removing && remove(removing)}
      />
    </div>
  )
}
