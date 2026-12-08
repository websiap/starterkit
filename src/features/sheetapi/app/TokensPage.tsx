/** @jsxImportSource react */
import { useState } from 'react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { AccountRow, CreatedToken, TokenRow } from '../contract'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { FormSheet } from '@/ui/FormSheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Badge } from '@/ui/components/badge'
import { Switch } from '@/ui/components/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { copyText } from './clipboard'

const ENDPOINT = '/api/admin/sheetapi/tokens'
const ACCOUNTS = '/api/admin/sheetapi/accounts?all=1'
type Form = { name: string; account_id: string }

export default function TokensPage() {
  const table = useDataTable<TokenRow>({ endpoint: ENDPOINT, defaultSort: 'id' })
  const { data: accounts = [] } = useQuery<AccountRow[]>({ queryKey: [ACCOUNTS] })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<TokenRow | null>(null)
  const [form, setForm] = useState<Form>({ name: '', account_id: '' })
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState<TokenRow | null>(null)
  const [created, setCreated] = useState<CreatedToken | null>(null)
  const columns: Column<TokenRow>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: row => <div className="space-y-1"><span className="font-medium">{row.name}</span><div className="font-mono text-xs text-muted-foreground">{row.token_prefix}</div></div> },
    { id: 'account_name', header: 'Akun Google', cell: row => row.account_name },
    { id: 'active', header: 'Status', cell: row => <div className="flex items-center gap-2"><Switch checked={row.active} aria-label={`${row.active ? 'Nonaktifkan' : 'Aktifkan'} token ${row.name}`} onCheckedChange={active => void request(`${ENDPOINT}/${row.id}`, 'PATCH', { active }).then(() => toast.success(active ? 'Token diaktifkan.' : 'Token dinonaktifkan.')).catch(error => toast.error(error.message))} /><Badge variant={row.active ? 'default' : 'secondary'}>{row.active ? 'Aktif' : 'Nonaktif'}</Badge></div> },
  ]
  function open(row?: TokenRow) { setEditing(row ?? null); setForm(row ? { name: row.name, account_id: String(row.account_id) } : { name: '', account_id: accounts[0] ? String(accounts[0].id) : '' }); setFormOpen(true) }
  async function save() {
    setBusy(true)
    try {
      const name = form.name.trim(), account_id = Number(form.account_id)
      if (!name) throw new Error('Nama token wajib diisi.')
      if (!Number.isSafeInteger(account_id) || account_id < 1) throw new Error('Pilih akun Google.')
      if (editing) {
        await request(`${ENDPOINT}/${editing.id}`, 'PATCH', { name, account_id })
        toast.success('Token berhasil diperbarui.')
        setFormOpen(false)
      } else {
        setCreated(await request<CreatedToken>(ENDPOINT, 'POST', { name, account_id }))
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan token.') }
    finally { setBusy(false) }
  }
  async function deleteToken() { if (!remove) return; await request(`${ENDPOINT}/${remove.id}`, 'DELETE'); toast.success('Token berhasil dihapus.'); setRemove(null) }
  const curl = created ? `curl '${window.location.origin}/api/v1/SPREADSHEET_ID' \\\n  -H 'X-Private-Api-Key: ${created.plaintext}'` : ''
  const fetchCode = created ? `fetch('${window.location.origin}/api/v1/SPREADSHEET_ID', {\n  headers: { 'X-Private-Api-Key': '${created.plaintext}' }\n})` : ''
  return <div className="space-y-6">
    <PageHeader title="Token API" description="Kelola akses API dan akun Google yang digunakan setiap token." actions={<Button onClick={() => open()} disabled={accounts.length === 0}><Plus />Buat token</Button>} />
    {accounts.length === 0 && <p className="text-sm text-muted-foreground">Tambahkan Akun Google terlebih dahulu sebelum membuat token.</p>}
    <DataTable table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari token…" empty="Belum ada token API." actions={row => <RowActions label={`Aksi untuk ${row.name}`} actions={[{ label: 'Ubah', onSelect: () => open(row) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemove(row) }]} />} />
    <FormSheet open={formOpen} onOpenChange={open => { setFormOpen(open); if (!open) setCreated(null) }}
      title={created ? 'Token berhasil dibuat' : editing ? 'Ubah token API' : 'Buat token API'}
      description={created ? 'Simpan token ini sekarang. Token rahasia hanya ditampilkan sekali dan tidak dapat dilihat kembali.' : 'Pilih akun Google yang akan digunakan token ini.'}
      dirty={!created && (form.name !== (editing?.name ?? '') || form.account_id !== String(editing?.account_id ?? accounts[0]?.id ?? ''))}
      busy={busy} onSubmit={() => { if (created) { setCreated(null); setFormOpen(false) } else void save() }}
      submitLabel={created ? 'Selesai' : editing ? 'Simpan perubahan' : 'Buat token'}>
      {created ? <>
        <div className="space-y-2"><Label htmlFor="new-token">Token API</Label><div className="flex flex-wrap gap-2 sm:flex-nowrap"><Input id="new-token" readOnly value={created.plaintext} className="font-mono" /><Button type="button" variant="outline" onClick={() => void copyText(created.plaintext)}><Copy />Salin token</Button></div></div>
        <div className="space-y-2"><p className="text-sm font-medium">Contoh curl</p><pre id="token-curl" className="overflow-x-auto rounded-md bg-muted p-3 text-xs"><code>{curl}</code></pre><Button type="button" size="sm" variant="outline" onClick={() => void copyText(curl)}>Salin curl</Button></div>
        <div className="space-y-2"><p className="text-sm font-medium">Contoh fetch</p><pre id="token-fetch" className="overflow-x-auto rounded-md bg-muted p-3 text-xs"><code>{fetchCode}</code></pre><Button type="button" size="sm" variant="outline" onClick={() => void copyText(fetchCode)}>Salin fetch</Button></div>
      </> : <>
        <div className="space-y-2"><Label htmlFor="token-name">Nama token</Label><Input id="token-name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required autoFocus placeholder="Contoh: Formulir situs" /></div>
        <div className="space-y-2"><Label htmlFor="token-account">Akun Google</Label><Select value={form.account_id} onValueChange={account_id => setForm({ ...form, account_id })}><SelectTrigger id="token-account"><SelectValue placeholder="Pilih akun" /></SelectTrigger><SelectContent>{accounts.map(account => <SelectItem key={account.id} value={String(account.id)}>{account.name} · {account.client_email}</SelectItem>)}</SelectContent></Select></div>
      </>}
    </FormSheet>
    <ConfirmDialog open={!!remove} onOpenChange={open => { if (!open) setRemove(null) }} title="Hapus token API?" description={`Token “${remove?.name ?? ''}” akan dicabut permanen.`} confirmLabel="Hapus token" destructive onConfirm={deleteToken} />
  </div>
}
