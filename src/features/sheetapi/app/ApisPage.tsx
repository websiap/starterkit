/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, Plus } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { FormSheet } from '@/ui/FormSheet'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { date, request, RequestError, type Workspace } from '@/ui/shared'
import { adminApi, apiPath, type ApiRow, type CreatedApi, type GoogleStatus } from '../contract'
import { GoogleOnboarding, googlePath } from './GooglePage'
import { KeyDialog } from './KeyDialog'
import { copyText } from './clipboard'

const listPath = `${adminApi}/apis`
const detailPath = (id: string) => `/app/apis/${id}`
const columns: Column<ApiRow>[] = [
  { id: 'name', header: 'Nama', sortable: true, cell: row => <Link className="block max-w-56 truncate font-medium hover:underline" to={detailPath(row.id)} title={row.name}>{row.name}</Link> },
  { id: 'endpoint', header: 'Endpoint', cell: row => {
    const endpoint = new URL(apiPath(row.id), location.origin).href
    return <div className="flex max-w-72 items-center gap-2"><code className="min-w-0 truncate text-xs" title={endpoint}>{endpoint}</code><Button size="icon-sm" variant="ghost" aria-label={`Salin endpoint ${row.name}`} onClick={() => void copyText(endpoint, 'Endpoint disalin.')}><Copy /></Button></div>
  } },
  { id: 'active', header: 'Status', cell: row => <Badge variant={row.active ? 'default' : 'secondary'}>{row.active ? 'Aktif' : 'Nonaktif'}</Badge> },
  { id: 'created_at', header: 'Dibuat', sortable: true, cell: row => date.format(row.created_at * 1000) },
]

type Failure = { message: string; code?: string; email?: string; spreadsheet_url?: string; api_id?: string }

export default function ApisPage() {
  const { user } = useOutletContext<Workspace>()
  return user.role === 'admin' ? <GoogleGate /> : <PageHeader title="API" description="Hanya administrator yang dapat mengelola API." />
}

function GoogleGate() {
  const google = useQuery<GoogleStatus>({ queryKey: [googlePath] })
  if (google.isPending) return <p role="status">Memuat koneksi Google…</p>
  if (google.isError && !google.data) return <Alert variant="destructive"><AlertDescription>{google.error.message} <Button variant="outline" onClick={() => void google.refetch()}>Coba lagi</Button></AlertDescription></Alert>
  return google.data?.email ? <ApiList /> : <GoogleOnboarding />
}

function ApiList() {
  const table = useDataTable<ApiRow>({ endpoint: listPath, defaultSort: '-created_at' })
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [created, setCreated] = useState<CreatedApi | null>(null)
  function close() { setOpen(false); setUrl(''); setFailure(null) }
  async function create() {
    setBusy(true)
    setFailure(null)
    try {
      setCreated(await request<CreatedApi>(listPath, 'POST', { url }))
      close()
    } catch (error) {
      const data = error instanceof RequestError ? error.data as Omit<Failure, 'message'> : null
      setFailure({ ...data, message: error instanceof Error ? error.message : 'API tidak dapat dibuat.' })
    } finally { setBusy(false) }
  }
  const share = failure?.code === 'share_required' && failure.email && failure.spreadsheet_url
  return <div className="space-y-6">
    <PageHeader title="API" description="Buat endpoint dari Google Spreadsheet yang Anda bagikan." actions={<Button onClick={() => setOpen(true)}><Plus />Buat API</Button>} />
    <DataTable table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari nama API…" empty="Belum ada API. Pilih Buat API untuk menghubungkan spreadsheet pertama." />
    <FormSheet open={open} onOpenChange={next => next ? setOpen(true) : close()} title="Buat API" description="Tempel URL dari bilah alamat Google Sheets." busy={busy} dirty={!!url.trim()} onSubmit={() => void create()} submitLabel={busy ? 'Memeriksa akses…' : share ? 'Cek lagi' : 'Cek akses dan buat API'}>
      <div className="space-y-2"><Label htmlFor="spreadsheet-url">URL Google Spreadsheet</Label><Input type="url" id="spreadsheet-url" value={url} onChange={event => { setUrl(event.target.value); setFailure(null) }} required disabled={busy} autoFocus placeholder="https://docs.google.com/spreadsheets/d/…/edit" /></div>
      {failure && <Alert variant={share ? 'default' : 'destructive'}><AlertDescription>
        <p>{failure.message}</p>
        {share && <><p className="font-medium break-all">{failure.email}</p><div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void copyText(failure.email!, 'Email disalin.')}><Copy />Salin email</Button>
          <Button asChild size="sm" variant="outline"><a href={failure.spreadsheet_url} target="_blank" rel="noreferrer">Buka spreadsheet<ExternalLink /></a></Button>
        </div></>}
        {failure.api_id && <Link to={detailPath(failure.api_id)} className="underline">Buka API yang sudah ada</Link>}
        {failure.code === 'google_setup' && <Link to="/admin/sheetapi/google" className="underline">Buka Pengaturan Google</Link>}
      </AlertDescription></Alert>}
    </FormSheet>
    {created && <KeyDialog issuedKey={created.key} onClose={() => setCreated(null)} next={detailPath(created.api.id)} />}
  </div>
}
