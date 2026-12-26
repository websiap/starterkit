/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'

type ApiKey = { id: number; name: string; key_prefix: string; scope: 'read' | 'write'; last_used_at: string | null; revoked_at: string | null; created_at: string }
type CreatedKey = ApiKey & { token: string; redacted: boolean }
const ENDPOINT = '/api/memokit/api-keys'

export default function ApiKeys() {
  const { data, error } = useQuery<ApiKey[]>({ queryKey: [ENDPOINT] })
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ApiKey['scope']>('read')
  const [token, setToken] = useState('')
  const [redacted, setRedacted] = useState(false)
  const [copied, setCopied] = useState(false)
  const [removing, setRemoving] = useState<ApiKey | null>(null)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFailure(''); setToken('')
    try { const result = await request<CreatedKey>(ENDPOINT, 'POST', { name, scope }); setToken(result.token); setRedacted(result.redacted); setName(''); setScope('read') }
    catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal membuat kunci API.') }
    finally { setBusy(false) }
  }
  async function revoke(key: ApiKey) {
    await request(`${ENDPOINT}/${key.id}`, 'DELETE')
    if (token && key.key_prefix === token.slice(0, 12)) setToken('')
  }
  async function copy() {
    try { await navigator.clipboard.writeText(token); setCopied(true); window.setTimeout(() => setCopied(false), 1800) }
    catch { setFailure('Gagal menyalin kunci. Pilih dan salin teks kunci secara manual.') }
  }
  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Kunci API" description="Buat kunci pribadi untuk integrasi dan skrip. Kunci hanya ditampilkan sekali." />
    {(error || failure) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || error?.message}</AlertDescription></Alert>}
    {token && <Alert role="status"><AlertDescription><p className="font-medium">Salin kunci ini sekarang. Kunci tidak dapat dilihat lagi.</p>{redacted && <p>Rahasia di dalam nama kunci disamarkan.</p>}<div className="mt-2 flex min-w-0 flex-col gap-2 sm:flex-row"><code className="min-w-0 flex-1 break-all rounded bg-muted p-2 text-xs">{token}</code><Button type="button" variant="outline" className="shrink-0" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Tersalin' : 'Salin kunci'}</Button></div></AlertDescription></Alert>}
    <Card><CardContent><form onSubmit={create} className="space-y-4"><h2 className="font-semibold">Buat kunci</h2><div className="space-y-2"><Label htmlFor="key-name">Nama kunci</Label><Input id="key-name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Contoh: skrip cadangan" /></div><div className="space-y-2"><Label htmlFor="key-scope">Izin</Label><select id="key-scope" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-72" value={scope} onChange={(event) => setScope(event.target.value as ApiKey['scope'])}><option value="read">Baca saja</option><option value="write">Baca dan tulis</option></select><p className="text-xs text-muted-foreground">Kunci tulis juga dapat membaca dan mengubah data.</p></div><Button type="submit" disabled={busy}>{busy ? 'Membuat…' : <><Plus />Buat kunci</>}</Button></form></CardContent></Card>
    {!data && !error && <p role="status">Memuat kunci…</p>}
    {data?.length === 0 && <div className="rounded-lg border border-dashed p-6 text-center"><KeyRound className="mx-auto mb-2 size-7 text-muted-foreground"/><p className="text-sm text-muted-foreground">Belum ada kunci API.</p></div>}
    {data && data.length > 0 && <ul className="space-y-3">{data.map(key => <li key={key.id}><Card>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="break-all font-medium">{key.name}</h3>
            <Badge variant={key.scope === 'write' ? 'default' : 'secondary'}>{key.scope === 'write' ? 'Baca dan tulis' : 'Baca'}</Badge>
            {key.revoked_at && <Badge variant="outline">Dicabut</Badge>}
          </div>
          <code className="block break-all text-xs text-muted-foreground">{key.key_prefix}••••••••</code>
          <p className="text-xs text-muted-foreground">Dibuat {date.format(new Date(key.created_at))}{key.last_used_at ? ` · Dipakai ${date.format(new Date(key.last_used_at))}` : ' · Belum pernah dipakai'}</p>
        </div>
        {!key.revoked_at && <Button type="button" variant="outline" className="shrink-0 self-start text-destructive hover:text-destructive sm:self-center" onClick={() => setRemoving(key)}><Trash2 />Cabut</Button>}
      </CardContent>
    </Card></li>)}</ul>}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive title={`Cabut kunci “${removing?.name ?? ''}”?`} description="Integrasi yang menggunakan kunci ini tidak lagi dapat mengakses API." confirmLabel="Cabut kunci" onConfirm={() => removing && revoke(removing)} />
  </div>
}
