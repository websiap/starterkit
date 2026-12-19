/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { MEMORY_TYPES, RELATIONS, type Edge, type Memory, type MemoryType, type Relation, type Space } from '../contract'

export const typeNames: Record<MemoryType, string> = { fact: 'Fakta', decision: 'Keputusan', procedure: 'Prosedur', preference: 'Preferensi', note: 'Catatan' }
export const relationNames: Record<Relation, string> = { references: 'Merujuk', contradicts: 'Bertentangan', supersedes: 'Menggantikan', similar_to: 'Serupa' }
type Detail = Memory & { documents: { slug: string; title: string }[] }
type Links = { edges: (Edge & { from_content: string; to_content: string })[] }
const base = '/api/memokit'
const select = 'h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm'
const split = (value: FormDataEntryValue | null) => String(value ?? '').split(',').map(part => part.trim()).filter(Boolean)
const timestamp = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'medium' })

export function MemoryDrawer({ id, close, spaces }: { id: number; close: () => void; spaces: Space[] }) {
  const { data: memory, error, refetch } = useQuery<Detail>({ queryKey: [`${base}/memories/${id}`] })
  const [busy, setBusy] = useState(false)
  const [forget, setForget] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [space, setSpace] = useState<string>()
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const saved = await request<{redacted: boolean}>(`${base}/memories/${id}`, 'PATCH', {
        content: data.get('content'), memory_type: data.get('memory_type'), space_id: Number(data.get('space_id')) || null,
        pinned: data.has('pinned'), tags: split(data.get('tags')), entities: split(data.get('entities')),
        source: data.get('source'), author: data.get('author'), author_kind: data.get('author_kind'), importance: Number(data.get('importance')),
      })
      toast.success(saved.redacted ? 'Perubahan disimpan. Rahasia disamarkan.' : 'Perubahan disimpan.')
      close()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Memori gagal disimpan.') }
    finally { setBusy(false) }
  }
  return <DetailDrawer open onOpenChange={open => { if (!open && !busy) close() }} title={`Detail memori #${id}`}
    loading={!memory && !error} error={error?.message} onRetry={() => void refetch()}>
    {memory && <div className="space-y-6 text-sm">
      <form className="space-y-4" onSubmit={save}>
        <label className="block space-y-1">Isi<Textarea name="content" defaultValue={memory.content} required maxLength={10000} className="min-h-32" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Tipe<select name="memory_type" className={select} defaultValue={memory.memory_type}>{MEMORY_TYPES.map(t => <option key={t} value={t}>{typeNames[t]}</option>)}</select></label>
          <label>Ruang<select name="space_id" className={select} value={space ?? memory.space_id ?? ''} onChange={e => setSpace(e.target.value)}>
            <option value="">Umum</option>
            {memory.space_id && !spaces.some(s => s.id === memory.space_id) && <option value={memory.space_id}>Ruang #{memory.space_id}</option>}
            {spaces.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select></label>
          <label>Tag (pisahkan dengan koma)<Input name="tags" defaultValue={memory.tags.join(', ')} /></label>
          <label>Entitas (pisahkan dengan koma)<Input name="entities" defaultValue={memory.entities.join(', ')} /></label>
          <label>Kepentingan<Input type="number" name="importance" required min="0" max="1" step="any" defaultValue={memory.importance} /></label>
          <label>Sumber<Input name="source" maxLength={300} defaultValue={memory.source} /></label>
          <label>Penulis<Input name="author" maxLength={80} defaultValue={memory.author} /></label>
          <label>Jenis penulis<select className={select} name="author_kind" defaultValue={memory.author_kind}><option value="human">Manusia</option><option value="agent">Agen AI</option></select></label>
        </div>
        <label className="flex items-center gap-2"><input name="pinned" type="checkbox" defaultChecked={memory.pinned} />Sematkan memori</label>
        <div className="flex flex-wrap gap-2"><Button disabled={busy} type="submit">Simpan perubahan</Button>
          <Button disabled={busy} type="button" variant="outline" className="text-destructive" onClick={() => setForget(true)}><Trash2 />Lupakan</Button></div>
      </form>
      <ConfirmDialog open={forget} onOpenChange={setForget} destructive title="Lupakan memori ini?" description="Isi dan relasi memori akan dihapus secara permanen." confirmLabel="Lupakan" onConfirm={async () => {
        await request(`${base}/memories/${id}${wrong ? '?reason=wrong' : ''}`, 'DELETE')
        close()
      }}><label className="flex gap-2 text-sm"><input type="checkbox" checked={wrong} onChange={e => setWrong(e.target.checked)} />Informasi keliru, tambahkan ke Daftar Tolak.</label></ConfirmDialog>
      <section className="space-y-2 border-t pt-4"><h3 className="font-semibold">Riwayat</h3>
        <p>Berlaku sejak {timestamp.format(new Date(memory.valid_from))}{memory.valid_to && ` hingga ${timestamp.format(new Date(memory.valid_to))}`}.</p>
        <p className="text-muted-foreground">Diperbarui {timestamp.format(new Date(memory.updated_at))}</p>
        {memory.superseded_by && <Link className="underline" to={`/app?view=${memory.superseded_by}`}>Lihat pengganti #{memory.superseded_by}</Link>}
      </section>
      {!!memory.documents.length && <section><h3 className="font-semibold">Dokumen terkait</h3>{memory.documents.map(doc => <Link className="block break-words underline" key={doc.slug} to={`/app/docs/${doc.slug}`}>{doc.title}</Link>)}</section>}
      <Relationships id={id} />
    </div>}
  </DetailDrawer>
}

function Relationships({ id }: { id: number }) {
  const { data, error } = useQuery<Links>({ queryKey: [`${base}/edges?id=${id}`] })
  const available = useQuery<{items: Memory[]}>({ queryKey: [`${base}/memories?size=50`] })
  const [target, setTarget] = useState('')
  const [relation, setRelation] = useState<Relation>('references')
  const [busy, setBusy] = useState(false)
  const [removingEdge, setRemovingEdge] = useState<Links['edges'][number] | null>(null)
  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(`${base}/edges`, 'POST', { from_id: id, to_id: Number(target), relation })
      setTarget('')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Relasi gagal disimpan.') }
    finally { setBusy(false) }
  }
  return <section className="space-y-3 border-t pt-4">
    <h3 className="font-semibold">Relasi</h3>
    <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <select className={select} aria-label="Jenis relasi" value={relation} onChange={e => setRelation(e.target.value as Relation)}>
        {RELATIONS.map(r => <option value={r} key={r}>{relationNames[r]}</option>)}
      </select>
      <Input aria-label="ID memori tujuan" placeholder="ID memori tujuan" required inputMode="numeric" pattern="[1-9][0-9]*" list="targets" value={target} onChange={e => setTarget(e.target.value)} />
      <datalist id="targets">{available.data?.items.filter(m => m.id !== id).map(m => <option key={m.id} value={m.id}>{m.content.slice(0, 80)}</option>)}</datalist>
      <Button disabled={busy || !target} type="submit">Tautkan</Button>
    </form>
    {error && <p role="alert">{error.message}</p>}
    {data?.edges.map(edge => <div className="flex items-start justify-between gap-2" key={edge.id}>
      <Link className="min-w-0 break-words hover:underline" to={`/app?view=${edge.from_id === id ? edge.to_id : edge.from_id}`}>
        #{edge.from_id} · {relationNames[edge.relation]} → #{edge.to_id}<br />{edge.from_id === id ? edge.to_content : edge.from_content}
      </Link>
      <Button size="sm" variant="ghost" className="shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setRemovingEdge(edge)}><Trash2 />Hapus</Button>
    </div>)}
    <Link className="underline" to="/app/graph">Jelajahi graf</Link>
    <ConfirmDialog open={removingEdge !== null} onOpenChange={open => { if (!open) setRemovingEdge(null) }} destructive title="Hapus relasi ini?"
      description={removingEdge && <>#{removingEdge.from_id} {relationNames[removingEdge.relation].toLowerCase()} #{removingEdge.to_id}. Kedua memori tetap ada; hanya hubungannya yang dihapus.</>}
      confirmLabel="Hapus relasi" onConfirm={() => removingEdge && request(`${base}/edges/${removingEdge.id}`, 'DELETE').catch(e => toast.error(e.message))} />
  </section>
}
