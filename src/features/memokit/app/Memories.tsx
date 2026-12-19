/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FileText, Pin, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { MEMORY_TYPES, type Hit, type Memory, type MemoryType, type Space } from '../contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'
import McpOnboarding from './McpOnboarding'
import { MemoryDrawer, typeNames } from './MemoryDrawer'

const extra = ['memory_type', 'space_id', 'tag', 'pinned', 'at', 'order']
const endpoint = '/api/memokit/memories'
const select = 'h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm'
type Result = Memory | Hit
function localDate(value: string) {
  const time = new Date(value)
  if (!Number.isFinite(time.valueOf())) return ''
  return new Date(time.valueOf() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export default function Memories() {
  const table = useDataTable<Result>({ endpoint, defaultSort: '-updated_at', extra })
  const { extra: filters, setExtra } = table
  const view = useViewParam()
  const { data: spaces = [], error } = useQuery<Space[]>({ queryKey: ['/api/memokit/spaces'] })
  const { data: status } = useQuery<{ indexed: number; pending: number; enabled: boolean }>({ queryKey: ['/api/memokit/status'] })
  const [content, setContent] = useState('')
  const [type, setType] = useState<MemoryType>('note')
  const [space, setSpace] = useState('')
  const [saving, setSaving] = useState(false)
  const mode = table.data && 'mode' in table.data && typeof table.data.mode === 'string' ? table.data.mode : null

  async function remember(event: FormEvent) {
    event.preventDefault()
    if (!content.trim() || saving) return
    setSaving(true)
    try {
      const saved = await request<{ redacted: boolean }>(endpoint, 'POST', { content, memory_type: type, space_id: Number(space) || null })
      setContent('')
      toast.success(saved.redacted ? 'Memori tersimpan. Rahasia disamarkan.' : 'Memori tersimpan.')
      if (table.state.page > 1) table.update({ page: 1 })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal menyimpan memori.') }
    finally { setSaving(false) }
  }

  const similarity = (item: Result) => 'similarity' in item && typeof item.similarity === 'number'
    ? <Badge variant="outline" title="Kemiripan semantik (kosinus)">kemiripan {item.similarity.toFixed(2).replace('.', ',')}</Badge> : null
  const columns: Column<Result>[] = [{
    id: 'content', header: 'Isi', className: 'w-full max-w-0 whitespace-normal',
    cell: item => 'entity_type' in item && item.entity_type === 'chunk'
      ? <Link className="block space-y-1 hover:text-primary" to={`/app/docs/${item.slug}`}>
        <span className="flex items-center gap-2 font-medium"><FileText className="size-4 shrink-0" />{item.title} · {item.heading}{similarity(item)}</span>
        <span className="line-clamp-3 break-words text-muted-foreground">{item.content}</span>
      </Link>
      : <button type="button" className="block w-full cursor-pointer text-left hover:text-primary" onClick={() => view.open(item.id)}>
        <span className="line-clamp-3 break-words whitespace-pre-wrap">{item.content}</span>
        <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">{typeNames[item.memory_type]}</Badge>
          {similarity(item)}
          {item.space_id && <span className="max-w-full truncate">{spaces.find(s => s.id === item.space_id)?.title}</span>}
          {item.tags.map(tag => <span className="break-all" key={tag}>#{tag}</span>)}
          {date.format(new Date(item.updated_at))}
        </span>
      </button>,
  }]
  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <PageHeader title="Memori" description="Simpan fakta, keputusan, dan prosedur untuk digunakan kembali."
      actions={<Link to="/app/maintenance" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground hover:underline">
        {mode && <Badge variant="secondary">{mode === 'hybrid' ? 'Hibrida' : 'Kata kunci'}</Badge>}
        {status?.enabled ? `${status.indexed} terindeks · ${status.pending} menunggu` : !mode && 'Pencarian kata kunci'}
      </Link>} />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <McpOnboarding />
    <form onSubmit={remember} className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
      <label htmlFor="quick-memory" className="text-sm font-medium">Memori baru</label>
      <Textarea id="quick-memory" value={content} onChange={event => setContent(event.target.value)} maxLength={10000} rows={3}
        placeholder="Apa yang perlu diingat? Ketik [[slug]] untuk menautkan dokumen." className="mt-2 resize-y" disabled={saving} />
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <select aria-label="Tipe memori baru" className={select} value={type} onChange={e => setType(e.target.value as MemoryType)}>
          {MEMORY_TYPES.map(t => <option key={t} value={t}>{typeNames[t]}</option>)}
        </select>
        <select aria-label="Ruang memori baru" className={select} value={space} onChange={e => setSpace(e.target.value)}>
          <option value="">Umum</option>{spaces.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <Button type="submit" className="col-span-2 sm:ml-auto" disabled={!content.trim() || saving}><Plus />{saving ? 'Menyimpan…' : 'Simpan memori'}</Button>
      </div>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Telusuri memori</h2>
      {table.state.q && <select aria-label="Urutan hasil" className={select} value={filters.order} onChange={e => setExtra({ order: e.target.value })}>
        <option value="">Urutan: gabungan kata kunci dan makna</option><option value="similarity">Urutan: kemiripan tertinggi</option>
      </select>}
      {Object.values(filters).some(Boolean) && <Button size="sm" variant="ghost" onClick={() => setExtra(Object.fromEntries(extra.map(k => [k, ''])))}><X />Hapus filter</Button>}
    </div>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1fr_auto_auto]">
      <select aria-label="Filter tipe" className={select} value={filters.memory_type} onChange={e => setExtra({ memory_type: e.target.value })}>
        <option value="">Semua tipe</option>{MEMORY_TYPES.map(t => <option key={t} value={t}>{typeNames[t]}</option>)}
      </select>
      <select aria-label="Filter ruang" className={select} value={filters.space_id} onChange={e => setExtra({ space_id: e.target.value })}>
        <option value="">Semua ruang</option><option value="null">Umum</option>{spaces.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
      </select>
      <Input key={filters.tag} aria-label="Filter tag" placeholder="Filter tag" maxLength={40} defaultValue={filters.tag}
        onBlur={e => { if (filters.tag !== e.target.value.trim()) setExtra({ tag: e.target.value.trim() }) }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <label className="flex h-9 items-center gap-2 px-1 text-sm"><input type="checkbox" checked={filters.pinned === 'true'} onChange={e => setExtra({ pinned: e.target.checked ? 'true' : '' })} />Disematkan</label>
      <Input type="datetime-local" aria-label="Lihat pada waktu" title="Lihat pada waktu" className="col-span-2 min-w-0 md:col-span-1" value={localDate(filters.at)}
        onChange={e => setExtra({ at: e.target.value ? new Date(e.target.value).toISOString() : '' })} />
    </div>
    <DataTable table={table} columns={columns} rowKey={item => `${'entity_type' in item ? item.entity_type : 'memory'}:${item.id}`}
      searchPlaceholder="Cari memori dan dokumen…" empty="Tidak ada hasil. Simpan memori baru atau ubah filter."
      actions={item => 'entity_type' in item && item.entity_type === 'chunk' ? null : <Button variant="ghost" size="icon"
        aria-label={item.pinned ? 'Lepas sematan' : 'Sematkan'} onClick={() => request(`${endpoint}/${item.id}`, 'PATCH', { pinned: !item.pinned }).catch(e => toast.error(e.message))}>
        <Pin className={item.pinned ? 'fill-current text-primary' : ''} /></Button>} />
    {view.id && <MemoryDrawer key={view.id} id={Number(view.id)} close={view.close} spaces={spaces} />}
  </div>
}
