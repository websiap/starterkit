/** @jsxImportSource react */
import { useState, type SubmitEvent } from 'react'
import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, KeyRound, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { adminApi, apiPath, operations, spreadsheetUrl, type ApiDetail, type ApiRow, type ApiSettings, type IssuedKey, type Operation } from '../contract'
import { date, queryClient, request, RequestError, type Workspace } from '@/ui/shared'
import { PageHeader } from '@/ui/page'
import { BarChart } from '@/ui/BarChart'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Badge } from '@/ui/components/badge'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { KeyDialog } from './KeyDialog'
import { copyText } from './clipboard'

const back = { to: '/app/apis', label: 'Daftar API' }
const operationsLabel: Record<Operation, string> = { read: 'Baca (GET)', search: 'Cari (GET)', create: 'Buat (POST)', update: 'Ubah (PATCH)', delete: 'Hapus (DELETE)' }
const utcDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function ApiDetailPage() {
  const { user } = useOutletContext<Workspace>()
  const { apiId } = useParams()
  return user.role === 'admin' ? <Detail key={apiId} id={apiId!} /> : <PageHeader title="Detail API" description="Hanya administrator yang dapat mengelola API." back={back} />
}

function Detail({ id }: { id: string }) {
  const path = `${adminApi}/apis/${id}`
  const query = useQuery<ApiDetail>({ queryKey: [path] })
  if (query.isPending) return <p role="status">Memuat detail API…</p>
  if (query.isError && !query.data) return <div className="space-y-4"><PageHeader title="Detail API" back={back} />
    <Alert variant="destructive"><AlertDescription>{query.error.message}</AlertDescription></Alert>
    {!(query.error instanceof RequestError && query.error.status === 404) && <Button variant="outline" onClick={() => void query.refetch()}>Coba lagi</Button>}
  </div>
  const { api, usage } = query.data!
  const endpoint = new URL(apiPath(id), location.origin).href
  return <div className="space-y-6">
    <PageHeader title={api.name} description={`Dibuat ${date.format(api.created_at * 1000)}`} back={back} />
    <Tabs defaultValue="overview" className="gap-4">
      <TabsList aria-label="Detail API"><TabsTrigger value="overview">Ringkasan</TabsTrigger><TabsTrigger value="settings">Pengaturan</TabsTrigger></TabsList>
      <TabsContent value="overview" className="space-y-4">
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2 rounded-lg border bg-card p-4"><h2 className="text-sm font-medium">Endpoint API</h2><div className="flex items-center gap-2">
            <code title={endpoint} className="min-w-0 truncate text-sm">{endpoint}</code>
            <Button size="icon-sm" variant="ghost" aria-label="Salin endpoint" onClick={() => void copyText(endpoint, 'Endpoint disalin.')}><Copy /></Button>
          </div></div>
          <div className="min-w-0 space-y-2 rounded-lg border bg-card p-4"><h2 className="text-sm font-medium">Spreadsheet</h2><a className="inline-flex items-center gap-2 text-sm text-primary underline" href={spreadsheetUrl(api.spreadsheet_id)} target="_blank" rel="noreferrer">Buka Google Sheets<ExternalLink className="size-4" /></a></div>
        </section>
        <Badge variant={api.active ? 'default' : 'secondary'}>{api.active ? 'Aktif' : 'Nonaktif'}</Badge>
        <section className="space-y-4 rounded-lg border bg-card p-4 sm:p-6"><div><h2 className="font-semibold">Pemakaian 30 hari terakhir</h2><p className="text-sm text-muted-foreground">Permintaan berhasil per hari (UTC), termasuk hari ini.</p></div>
          <BarChart data={usage.map(({ day, count }) => ({ label: utcDate.format(new Date(day)), value: count }))} label="Permintaan berhasil per hari" empty="Belum ada permintaan API yang berhasil." />
        </section>
      </TabsContent>
      <TabsContent value="settings"><Settings api={api} path={path} /></TabsContent>
    </Tabs>
  </div>
}

function Settings({ api, path }: { api: ApiRow; path: string }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<ApiSettings>(api)
  const [confirm, setConfirm] = useState<'public' | 'rotate' | 'delete' | null>(null)
  const [issued, setIssued] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; email?: string } | null>(null)
  const dirty = draft.name !== api.name || draft.active !== api.active || draft.public_read !== api.public_read || operations.some(op => draft.permissions[op] !== api.permissions[op])
  async function save() {
    setBusy(true); setError(null)
    try {
      const saved = await request<ApiRow>(path, 'PATCH', { name: draft.name, active: draft.active, public_read: draft.public_read, permissions: draft.permissions })
      queryClient.setQueryData<ApiDetail>([path], current => current && { ...current, api: saved })
      setDraft(saved)
      toast.success('Pengaturan API disimpan.')
    } catch (e) {
      const data = e instanceof RequestError ? e.data as { code?: string; email?: string } : null
      setError({ message: e instanceof Error ? e.message : 'Pengaturan tidak dapat disimpan.', email: data?.code === 'editor_required' ? data.email : undefined })
    } finally { setBusy(false) }
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || busy) return
    if (draft.public_read && !api.public_read) setConfirm('public')
    else void save()
  }
  async function confirmAction() {
    if (confirm === 'public') await save()
    else if (confirm === 'rotate') setIssued((await request<IssuedKey>(`${path}/rotate-key`, 'POST')).key)
    else if (confirm === 'delete') {
      await request(path, 'DELETE')
      toast.success('API dihapus.')
      void navigate(back.to, { replace: true })
    }
  }
  return <div className="max-w-2xl space-y-4">
    <form className="space-y-5 rounded-lg border bg-card p-4 sm:p-6" onSubmit={submit}>
      <div className="space-y-2"><Label htmlFor="api-name">Nama</Label><Input id="api-name" required maxLength={200} disabled={busy} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></div>
      <label className="flex items-start gap-3"><Switch checked={draft.active} disabled={busy} onCheckedChange={active => setDraft({ ...draft, active })} /><span className="text-sm">API aktif<span className="block text-muted-foreground">Saat nonaktif, endpoint tidak dapat digunakan.</span></span></label>
      <fieldset className="space-y-3 border-t pt-4"><legend className="pr-2 text-sm font-medium">Operasi yang diizinkan</legend>
        {operations.map(op => <label key={op} className="flex items-center gap-3 text-sm"><Switch checked={draft.permissions[op]} disabled={busy} onCheckedChange={enabled => setDraft({ ...draft, permissions: { ...draft.permissions, [op]: enabled } })} />{operationsLabel[op]}</label>)}
      </fieldset>
      <label className="flex items-start gap-3 border-t pt-4"><Switch checked={draft.public_read} disabled={busy} onCheckedChange={public_read => setDraft({ ...draft, public_read })} /><span className="text-sm">Baca publik<span className="block text-muted-foreground">Baca dan cari yang diizinkan tidak perlu kunci. Kunci tetap wajib untuk menulis.</span></span></label>
      {error && <Alert variant="destructive"><AlertDescription><p>{error.message}</p>{error.email && <div className="flex flex-wrap items-center gap-2"><span className="break-all font-medium">{error.email}</span><Button type="button" size="icon-sm" variant="outline" aria-label="Salin email" onClick={() => void copyText(error.email!, 'Email disalin.')}><Copy /></Button><a className="underline" href={spreadsheetUrl(api.spreadsheet_id)} target="_blank" rel="noreferrer">Buka spreadsheet</a></div>}</AlertDescription></Alert>}
      <Button type="submit" disabled={!dirty || busy}>{busy ? 'Menyimpan…' : 'Simpan perubahan'}</Button>
    </form>
    <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-6"><h2 className="font-semibold">Kunci API</h2><p className="text-sm text-muted-foreground">Buat kunci baru jika kunci lama hilang atau perlu dicabut.</p><Button variant="outline" onClick={() => setConfirm('rotate')}><KeyRound />Rotasi kunci</Button></section>
    <section className="space-y-3 rounded-lg border border-destructive/40 bg-card p-4 sm:p-6"><h2 className="font-semibold">Hapus API</h2><p className="text-sm text-muted-foreground">Endpoint berhenti bekerja. Spreadsheet Google tetap utuh.</p><Button variant="destructive" onClick={() => setConfirm('delete')}><Trash2 />Hapus API</Button></section>
    <ConfirmDialog open={confirm !== null} onOpenChange={open => { if (!open) setConfirm(null) }}
      title={confirm === 'delete' ? 'Hapus API?' : confirm === 'rotate' ? 'Rotasi kunci API?' : 'Aktifkan baca publik?'}
      description={confirm === 'delete' ? 'Pendaftaran dan riwayat pemakaian API dihapus. Spreadsheet Google tidak diubah.' : confirm === 'rotate' ? 'Kunci lama tidak berlaku untuk permintaan berikutnya. Simpan kunci baru saat ditampilkan.' : 'Operasi baca yang diizinkan bisa menampilkan data dan struktur dari semua tab spreadsheet kepada siapa pun.'}
      confirmLabel={confirm === 'delete' ? 'Hapus API' : confirm === 'rotate' ? 'Rotasi kunci' : 'Aktifkan baca publik'} destructive={confirm === 'delete'} onConfirm={confirmAction} />
    {issued && <KeyDialog issuedKey={issued} onClose={() => setIssued('')} />}
  </div>
}
