/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

type Space = { id: number; slug: string; title: string; description: string; created_at: string; updated_at: string }
type SpaceInput = Pick<Space, 'slug' | 'title' | 'description'>
const ENDPOINT = '/api/memokit/spaces'
const empty: SpaceInput = { slug: '', title: '', description: '' }

export default function Spaces() {
  const { data, error } = useQuery<Space[]>({ queryKey: [ENDPOINT] })
  const [form, setForm] = useState<SpaceInput>(empty)
  const [editing, setEditing] = useState<number | null>(null)
  const [removing, setRemoving] = useState<Space | null>(null)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault(); setFailure(''); setBusy(true)
    try {
      const result = await request<{redacted: boolean}>(editing === null ? ENDPOINT : `${ENDPOINT}/${editing}`, editing === null ? 'POST' : 'PATCH', form)
      toast.success(result.redacted ? 'Ruang disimpan. Rahasia disamarkan.' : editing === null ? 'Ruang dibuat.' : 'Ruang disimpan.')
      setForm(empty); setEditing(null)
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal menyimpan ruang.') }
    finally { setBusy(false) }
  }
  async function remove(space: Space) {
    await request(`${ENDPOINT}/${space.id}`, 'DELETE')
    toast.success('Ruang dihapus. Memori dan dokumen tetap tersimpan sebagai Umum.')
    if (editing === space.id) { setEditing(null); setForm(empty) }
  }
  return <div className="max-w-4xl space-y-6">
    <PageHeader title="Ruang" description="Kelompokkan memori dan dokumen berdasarkan topik atau proyek." />
    {(error || failure) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || error?.message}</AlertDescription></Alert>}
    <Card><CardContent><form onSubmit={save} className="space-y-4">
      <h2 className="font-medium">{editing === null ? 'Ruang baru' : 'Sunting ruang'}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="space-title">Nama</Label><Input id="space-title" required maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="space-slug">Slug</Label><Input id="space-slug" required pattern="[a-z0-9][a-z0-9\-]{0,63}" maxLength={64} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} aria-describedby="space-slug-help" /><p id="space-slug-help" className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung.</p></div>
      </div>
      <div className="space-y-2"><Label htmlFor="space-description">Deskripsi</Label><Textarea id="space-description" maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : editing === null ? <><Plus />Buat ruang</> : 'Simpan perubahan'}</Button>{editing !== null && <Button type="button" variant="outline" onClick={() => { setEditing(null); setForm(empty); setFailure('') }}>Batal</Button>}</div>
    </form></CardContent></Card>
    {!data && !error && <p role="status">Memuat ruang…</p>}
    {data?.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Belum ada ruang.</p>}
    {data && data.length > 0 && <ul className="grid gap-3 sm:grid-cols-2">{data.map((space) => <li key={space.id}><Card className="h-full"><CardContent className="flex h-full flex-col gap-3">
      <div className="min-w-0"><h2 className="break-words font-medium">{space.title}</h2><code className="break-all text-xs text-muted-foreground">{space.slug}</code>{space.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{space.description}</p>}</div>
      <div className="mt-auto flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => { setEditing(space.id); setForm({ slug: space.slug, title: space.title, description: space.description }); setFailure('') }}><Pencil />Sunting</Button><Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setRemoving(space)}><Trash2 />Hapus</Button></div>
    </CardContent></Card></li>)}</ul>}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive title={`Hapus ruang “${removing?.title ?? ''}”?`} description="Memori dan dokumen di ruang ini tidak dihapus. Keduanya akan menjadi Umum." confirmLabel="Hapus" onConfirm={() => removing && remove(removing)} />
  </div>
}
