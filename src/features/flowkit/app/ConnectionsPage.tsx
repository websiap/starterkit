/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react'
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
import { KeyValueEditor, serializeKeyValue, type KeyValuePair } from './StepFields'

export default function ConnectionsPage() {
  const { data, isLoading } = useQuery<{ connections: Connection[] }>({ queryKey: ['/api/flowkit/connections'] })
  const { data: catalog } = useQuery<{ apps: AppMeta[] }>({ queryKey: ['/api/flowkit/catalog'] })

  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Connection | null>(null)
  const [name, setName] = useState('')
  const [appKey, setAppKey] = useState('telegram')
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
  const [kvPairs, setKvPairs] = useState<KeyValuePair[]>([{ key: 'token', value: '' }])
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Connection | null>(null)

  const connections = data?.connections ?? []
  const apps = (catalog?.apps ?? []).filter(a => a.authFields.length > 0 || a.key === 'http')
  const selectedApp = apps.find(a => a.key === appKey)
  const authFields = selectedApp?.authFields ?? []

  function openCreate() {
    setEditing(null)
    setName('')
    setAppKey('telegram')
    setFieldValues({})
    setKvPairs([{ key: 'token', value: '' }])
    setOpen(true)
  }

  function openEdit(conn: Connection) {
    setEditing(conn)
    setName(conn.name)
    setAppKey(conn.app_key)
    setFieldValues({})
    const existingKeys = Array.isArray(conn.meta?.fields) ? (conn.meta.fields as string[]) : ['token']
    setKvPairs(existingKeys.map(k => ({ key: k, value: '' })))
    setOpen(true)
  }

  async function save() {
    if (!name.trim()) return
    const credentials: Record<string, string> = authFields.length > 0
      ? Object.fromEntries(Object.entries(fieldValues).filter(([, v]) => v.trim() !== ''))
      : Object.fromEntries(Object.entries(serializeKeyValue(kvPairs)).filter(([, v]) => v.trim() !== ''))

    if (!editing && Object.keys(credentials).length === 0) {
      toast.error('Isi minimal satu field kredensial.')
      return
    }

    setBusy(true)
    try {
      if (editing) {
        await request(`/api/flowkit/connections/${editing.id}`, 'PATCH', {
          name: name.trim(),
          ...(Object.keys(credentials).length > 0 ? { credentials } : {}),
        })
        toast.success('Koneksi diperbarui.')
      } else {
        await request('/api/flowkit/connections', 'POST', { name: name.trim(), app_key: appKey, credentials })
        toast.success('Koneksi tersimpan terenkripsi.')
      }
      setOpen(false)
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
        actions={<Button onClick={openCreate}><Plus className="size-4" />Tambah koneksi</Button>}
      />

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg border bg-muted/40" />
      ) : connections.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="Belum ada koneksi tersimpan"
          description="Kredensial disimpan terenkripsi dengan SETTINGS_KEY dan tidak pernah ditampilkan ulang ke browser."
          action={<Button onClick={openCreate}><Plus className="size-4" />Tambah koneksi</Button>}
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
                <TableHead className="w-24" />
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
                    <TableCell className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Edit ${conn.name}`} onClick={() => openEdit(conn)}>
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" aria-label={`Hapus ${conn.name}`} onClick={() => setRemoving(conn)}>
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
        title={editing ? `Edit koneksi “${editing.name}”` : 'Tambah koneksi baru'}
        description={
          editing
            ? 'Kosongkan nilai rahasia jika hanya ingin mengubah nama koneksi. Mengisi nilai baru akan mengganti kredensial lama.'
            : 'Nilai kredensial langsung dienkripsi di server dan hanya ringkasan tersamarnya yang ditampilkan.'
        }
        dirty={Boolean(name.trim())}
        busy={busy}
        onSubmit={() => void save()}
        submitLabel={editing ? 'Simpan perubahan' : 'Simpan koneksi'}
      >
        <div className="space-y-2">
          <Label htmlFor="conn-name">Nama koneksi</Label>
          <Input id="conn-name" placeholder="Contoh: API Toko Produksi" value={name} onChange={e => setName(e.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label>Aplikasi</Label>
          <Select value={appKey} onValueChange={setAppKey} disabled={editing !== null}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {apps.map(a => <SelectItem key={a.key} value={a.key}>{a.name} ({a.key})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {authFields.length > 0 ? (
          <div className="space-y-3">
            {authFields.map(field => {
              const isSecret = /token|key|pass|secret/i.test(field.key)
              return (
                <div key={field.key} className="space-y-1.5">
                  <Label htmlFor={`auth-${field.key}`}>{field.label}</Label>
                  {field.type === 'text' ? (
                    <Textarea
                      id={`auth-${field.key}`}
                      rows={5}
                      className="font-mono text-xs"
                      placeholder={editing ? 'Biarkan kosong untuk mempertahankan nilai lama' : (field.placeholder ?? '')}
                      value={fieldValues[field.key] ?? ''}
                      onChange={e => setFieldValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  ) : (
                    <Input
                      id={`auth-${field.key}`}
                      type={isSecret ? 'password' : 'text'}
                      placeholder={editing ? 'Biarkan kosong untuk mempertahankan nilai lama' : (field.placeholder ?? '')}
                      value={fieldValues[field.key] ?? ''}
                      onChange={e => setFieldValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}
                  {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="space-y-2">
            <Label>Pasangan Kredensial</Label>
            <KeyValueEditor
              fieldKey="credentials"
              pairs={kvPairs}
              onFocusSlot={() => {}}
              onChange={setKvPairs}
            />
            <p className="text-xs text-muted-foreground">
              {editing ? 'Biarkan nilai kosong jika tidak ingin mengganti rahasia yang tersimpan.' : 'Contoh: key = token, value = sk-live-…'}
            </p>
          </div>
        )}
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
