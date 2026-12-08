/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Plus, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { parseCredentials, type AccountRow } from '../contract'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { FormSheet } from '@/ui/FormSheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { request, RequestError } from '@/ui/shared'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { Badge } from '@/ui/components/badge'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { copyText } from './clipboard'

const ENDPOINT = '/api/admin/sheetapi/accounts'
type Form = { name: string; credentials: string }
const EMPTY_FORM: Form = { name: '', credentials: '' }

export default function AccountsPage() {
  const table = useDataTable<AccountRow>({ endpoint: ENDPOINT, defaultSort: 'id' })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AccountRow | null>(null)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [remove, setRemove] = useState<AccountRow | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const columns: Column<AccountRow>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: row => <div className="flex items-center gap-2 font-medium">{row.name}{row.is_default && <Badge>Default</Badge>}</div> },
    { id: 'email', header: 'Email', cell: row => <div className="flex items-center gap-2"><span className="break-all">{row.client_email}</span><Button size="icon-sm" variant="ghost" aria-label={`Salin email ${row.client_email}`} onClick={() => void copyText(row.client_email, 'Email akun Google disalin.')}><Copy /></Button></div> },
    { id: 'token_count', header: 'Token', cell: row => row.token_count },
  ]
  function open(row?: AccountRow) {
    setEditing(row ?? null); setConflict(null)
    setForm(row ? { name: row.name, credentials: '' } : EMPTY_FORM)
    setFormOpen(true)
  }
  async function save() {
    setBusy(true); setConflict(null)
    try {
      const name = form.name.trim()
      if (!name) throw new Error('Nama akun wajib diisi.')
      const credentials = form.credentials.trim() ? parseCredentials(form.credentials.trim()) : null
      if (form.credentials.trim() && !credentials) throw new Error('Kredensial tidak valid. Tempel JSON Service Account atau base64 JSON yang benar.')
      if (!editing && !credentials) throw new Error('Kredensial Service Account wajib diisi.')
      const body = { name, ...(credentials ? { credentials } : {}) }
      await request(editing ? `${ENDPOINT}/${editing.id}` : ENDPOINT, editing ? 'PATCH' : 'POST', body)
      if (editing) toast.success('Akun berhasil diperbarui.')
      else toast.success('Akun berhasil ditambahkan.', { description: 'Salin email akun dan bagikan spreadsheet uji dari Google Sheets.' })
      setFormOpen(false)
      setForm(EMPTY_FORM)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan akun.') }
    finally { setBusy(false) }
  }
  async function deleteAccount() {
    if (!remove) return
    try { await request(`${ENDPOINT}/${remove.id}`, 'DELETE'); toast.success('Akun berhasil dihapus.'); setRemove(null); setConflict(null) }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menghapus akun.'
      setConflict(error instanceof RequestError && error.status === 409 ? message : null)
      throw error
    }
  }
  return <div className="space-y-6">
    <PageHeader title="Akun Google" description="Kelola Service Account untuk mengakses Google Sheets." actions={<Button onClick={() => open()}><Plus />Tambah akun</Button>} />
    <DataTable table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari nama akun…" empty="Belum ada akun Google. Tambahkan akun Service Account untuk memulai." actions={row => <RowActions label={`Aksi untuk ${row.name}`} actions={[{ label: 'Ubah', onSelect: () => open(row) }, { label: 'Jadikan default', icon: Star, hidden: row.is_default, onSelect: () => void request(`${ENDPOINT}/${row.id}`, 'PATCH', { is_default: true }).then(() => toast.success('Akun default diperbarui.')).catch(error => toast.error(error.message)) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => { setConflict(null); setRemove(row) } }]} />} />
    {!!table.data?.total && <section className="space-y-2 rounded-lg border p-4 text-sm" aria-labelledby="share-spreadsheet">
      <h2 id="share-spreadsheet" className="font-semibold">Bagikan spreadsheet ke akun ini</h2>
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Salin email Service Account dari tabel.</li>
        <li>Di Google Sheets, klik <strong>Bagikan</strong> (<strong>Share</strong>) dan masukkan email itu. Gunakan <strong>Viewer</strong> untuk baca saja atau <strong>Editor</strong> untuk menulis.</li>
        <li>Matikan <strong>Notify people</strong> sebelum menyimpan. Pastikan file muncul di menu <Link to="/app/spreadsheets" className="font-medium text-primary underline underline-offset-2">Spreadsheet</Link>.</li>
      </ol>
    </section>}
    <FormSheet open={formOpen} onOpenChange={open => { setFormOpen(open); if (!open) { setForm(EMPTY_FORM); setEditing(null) } }} title={editing ? 'Ubah akun Google' : 'Tambah akun Google'} description="Kredensial disimpan terenkripsi dan tidak ditampilkan kembali." dirty={form.name !== (editing?.name ?? '') || !!form.credentials} busy={busy} onSubmit={() => void save()} submitLabel={editing ? 'Simpan perubahan' : 'Tambah akun'}>
      <div className="space-y-2"><Label htmlFor="account-name">Nama akun</Label><Input id="account-name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required autoFocus placeholder="Contoh: Google Sheets utama" /></div>
      <div className="space-y-2"><Label htmlFor="account-credentials">Kredensial Service Account {editing ? '(opsional, untuk mengganti)' : ''}</Label><Textarea id="account-credentials" value={form.credentials} onChange={e => setForm({ ...form, credentials: e.target.value })} placeholder="Tempel JSON atau base64 JSON kredensial" autoComplete="off" spellCheck={false} /></div>
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium text-primary">Cara mendapatkan file JSON</summary>
        <div className="mt-3 space-y-3 text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2">
          <p>Service Account adalah akun yang SheetAPI gunakan untuk membuka spreadsheet. Akun ini bukan akun Gmail pribadi.</p>
          <ol className="list-decimal space-y-2 pl-5">
            <li>Pilih project Google Cloud. Jika belum punya, <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">buat project baru</a>.</li>
            <li>Aktifkan <a href="https://console.cloud.google.com/apis/enableflow;apiid=sheets.googleapis.com" target="_blank" rel="noreferrer">Google Sheets API</a> dan <a href="https://console.cloud.google.com/apis/enableflow;apiid=drive.googleapis.com" target="_blank" rel="noreferrer">Google Drive API</a> di project yang sama.</li>
            <li>Buka <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noreferrer">Service Accounts</a>. Klik <strong>Create service account</strong>, beri nama, lalu klik <strong>Done</strong>. Jangan tambahkan role Google Cloud untuk akses spreadsheet.</li>
            <li>Buka akun yang baru dibuat. Pilih <strong>Keys → Add key → Create new key → JSON → Create</strong>.</li>
            <li>Unggah file JSON yang terunduh di bawah ini. Jangan bagikan file lewat chat atau simpan di Git.</li>
          </ol>
          <p>Jika <strong>Create new key</strong> diblokir, minta admin Google Cloud memeriksa <a href="https://docs.cloud.google.com/iam/docs/keys-create-delete#allow-creation" target="_blank" rel="noreferrer">kebijakan pembuatan kunci</a>.</p>
        </div>
      </details>
      <div className="space-y-2"><Label htmlFor="account-file">Atau unggah file JSON</Label><Input id="account-file" type="file" accept=".json,application/json" onChange={async e => {
        const input = e.currentTarget
        const file = input.files?.[0]
        if (!file) return
        input.value = ''
        if (file.size > 512 * 1024) { toast.error('Ukuran file terlalu besar.'); return }
        try {
          const credentials = await file.text()
          if (input.isConnected) setForm(prev => ({ ...prev, credentials }))
        } catch { toast.error('File tidak dapat dibaca.') }
      }} /></div>
    </FormSheet>
    <ConfirmDialog open={!!remove} onOpenChange={open => { if (!open) { setRemove(null); setConflict(null) } }} title="Hapus akun Google?" description={`Akun “${remove?.name ?? ''}” akan dihapus.`} confirmLabel="Hapus akun" destructive onConfirm={deleteAccount}>
      {conflict && <Alert variant="destructive"><AlertDescription>{conflict}</AlertDescription></Alert>}
    </ConfirmDialog>
  </div>
}
