/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { KEY_NAME_MAX, type ApiKeySummary } from '@/features/keepit/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, queryClient, request } from '@/ui/shared'
import { CopyText } from './CopyText'

const ENDPOINT = '/api/keepit/api-keys'

export default function ApiKeys() {
  const { data: keys, error } = useQuery<ApiKeySummary[]>({ queryKey: [ENDPOINT] })
  const [name, setName] = useState('')
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null)
  const [removing, setRemoving] = useState<ApiKeySummary | null>(null)
  // Apart from `removing`, so the name stays in the dialog while it fades out.
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const reload = () => queryClient.invalidateQueries({ queryKey: [ENDPOINT] })

  async function create(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setFailure('')
    try {
      setCreated(await request<{ id: string; key: string }>(ENDPOINT, 'POST', { name }))
      setName('')
      await reload()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Gagal membuat kunci API.')
    } finally { setBusy(false) }
  }
  async function revoke(key: ApiKeySummary) {
    await request(`${ENDPOINT}/${key.id}`, 'DELETE')
    if (created?.id === key.id) setCreated(null)
    await reload()
  }

  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Kunci API" description="Setiap kunci memberi akses penuh ke bookmark Anda. Masuk dari aplikasi juga membuat satu kunci." />
    {(error || failure) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || error?.message}</AlertDescription></Alert>}
    {created && <Alert role="status"><AlertDescription className="space-y-2"><p className="font-medium text-foreground">Salin kunci ini sekarang. Kunci tidak bisa dilihat lagi.</p><CopyText text={created.key} label="Salin kunci" /></AlertDescription></Alert>}
    <Card><CardContent>
      <form onSubmit={create} className="space-y-2">
        <Label htmlFor="key-name">Nama kunci</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input id="key-name" required maxLength={KEY_NAME_MAX} value={name} onChange={event => setName(event.target.value)} placeholder="Contoh: HP pribadi" />
          <Button type="submit" className="shrink-0" disabled={busy}><Plus />{busy ? 'Membuat…' : 'Buat kunci'}</Button>
        </div>
      </form>
    </CardContent></Card>
    {!keys && !error && <Skeleton className="h-20 w-full" />}
    {keys?.length === 0 && <EmptyState icon={KeyRound} title="Belum ada kunci API" description="Kunci muncul di sini setelah Anda membuatnya atau masuk dari aplikasi." />}
    {!!keys?.length && <ul className="divide-y rounded-lg border">{keys.map(key => <li key={key.id} className="flex items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="break-words font-medium">{key.name}</p>
        <p className="text-xs text-muted-foreground">Dibuat {date.format(new Date(key.created_at))} · {key.last_used_at ? `Terakhir dipakai ${date.format(new Date(key.last_used_at))}` : 'Belum pernah dipakai'}</p>
      </div>
      <Button type="button" variant="outline" size="sm" className="shrink-0 text-destructive hover:text-destructive" aria-label={`Cabut ${key.name}`} onClick={() => { setRemoving(key); setConfirming(true) }}><Trash2 />Cabut</Button>
    </li>)}</ul>}
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive title={`Cabut kunci “${removing?.name ?? ''}”?`}
      description="Aplikasi yang memakai kunci ini langsung keluar. Bookmark Anda tidak terhapus." confirmLabel="Cabut kunci" onConfirm={() => removing && revoke(removing)} />
  </div>
}
