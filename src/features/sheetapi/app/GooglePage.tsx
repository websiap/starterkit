/** @jsxImportSource react */
import { useState, type SubmitEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Sheet } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/ui/page'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { queryClient, request } from '@/ui/shared'
import { adminApi, parseCredentials, type GoogleStatus } from '../contract'
import { copyText } from './clipboard'

export const googlePath = `${adminApi}/google`

export function GoogleForm({ replacing, onSaved, onCancel }: { replacing: boolean; onSaved?: () => void; onCancel?: () => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const credentials = parseCredentials(value)
    if (!credentials) { setError('Masukkan JSON Service Account yang valid.'); return }
    setBusy(true)
    try {
      const result = await request<GoogleStatus>(googlePath, 'PUT', { credentials })
      queryClient.setQueryData([googlePath], result)
      setValue('')
      toast.success('Koneksi Google disimpan.')
      onSaved?.()
    } catch (e) { setError(e instanceof Error ? e.message : 'Koneksi Google tidak dapat disimpan.') }
    finally { setBusy(false) }
  }
  return <form onSubmit={save} className="max-w-2xl space-y-4 rounded-lg border bg-card p-4 sm:p-6">
    {replacing && <Alert><AlertDescription>Jika email berubah, bagikan kembali spreadsheet yang terdaftar ke email baru agar API tetap berfungsi.</AlertDescription></Alert>}
    <details className="rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium text-primary">Cara mendapatkan file JSON</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground [&_a]:text-primary [&_a]:underline">
        <li>Pilih atau <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">buat proyek Google Cloud</a>.</li>
        <li>Aktifkan <a href="https://console.cloud.google.com/apis/enableflow;apiid=sheets.googleapis.com" target="_blank" rel="noreferrer">Google Sheets API</a>. Untuk operasi tulis, aktifkan juga <a href="https://console.cloud.google.com/apis/enableflow;apiid=drive.googleapis.com" target="_blank" rel="noreferrer">Google Drive API</a>.</li>
        <li>Di <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noreferrer">Service Accounts</a>, klik <strong>Create service account</strong>. Tidak perlu menambahkan role Google Cloud untuk mengakses spreadsheet.</li>
        <li>Pilih <strong>Keys → Add key → Create new key → JSON</strong>. Jika diblokir, minta admin Google Cloud memeriksa <a href="https://docs.cloud.google.com/iam/docs/keys-create-delete#allow-creation" target="_blank" rel="noreferrer">kebijakan pembuatan kunci</a>.</li>
      </ol>
    </details>
    <div className="space-y-2"><Label htmlFor="google-json">JSON Service Account</Label><Textarea id="google-json" value={value} onChange={event => { setValue(event.target.value); setError('') }} rows={5} placeholder="Tempel isi file JSON" autoComplete="off" spellCheck={false} disabled={busy} /></div>
    <div className="space-y-2"><Label htmlFor="google-file">Atau unggah file JSON</Label><Input id="google-file" type="file" accept=".json,application/json" disabled={busy} onChange={async event => {
      const input = event.currentTarget
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      if (file.size > 500 * 1024) { setError('Ukuran file terlalu besar.'); return }
      try { const text = await file.text(); if (input.isConnected) { setValue(text); setError('') } }
      catch { setError('File tidak dapat dibaca.') }
    }} /></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !value.trim()}>{busy ? 'Memeriksa kredensial…' : replacing ? 'Simpan kredensial baru' : 'Hubungkan Google'}</Button>
      {onCancel && <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Batal</Button>}
    </div>
  </form>
}

export function GoogleOnboarding() {
  return <div className="space-y-6">
    <PageHeader title="Hubungkan Google" description="Siapkan satu Service Account untuk mengakses spreadsheet yang Anda bagikan. Kredensial disimpan terenkripsi dan tidak ditampilkan kembali." />
    <GoogleForm replacing={false} />
  </div>
}

export default function GooglePage() {
  const google = useQuery<GoogleStatus>({ queryKey: [googlePath] })
  const [replacing, setReplacing] = useState(false)
  return <div className="space-y-6">
    <PageHeader title="Pengaturan Google" description="Kelola Service Account yang digunakan semua API di instance ini." />
    {google.isPending ? <p role="status">Memuat koneksi Google…</p> : google.isError ? <Alert variant="destructive"><AlertDescription>{google.error.message} <Button variant="outline" onClick={() => void google.refetch()}>Coba lagi</Button></AlertDescription></Alert> : google.data.email ? <>
      <section className="flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="min-w-0"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Sheet className="size-4" />Email Service Account</p><p className="break-all font-medium">{google.data.email}</p></div>
        <Button variant="outline" onClick={() => void copyText(google.data.email!, 'Email disalin.')}><Copy />Salin email</Button>
        {!replacing && <Button onClick={() => setReplacing(true)}>Ganti kredensial</Button>}
      </section>
      {replacing && <GoogleForm replacing onSaved={() => setReplacing(false)} onCancel={() => setReplacing(false)} />}
    </> : <GoogleForm replacing={false} />}
  </div>
}
