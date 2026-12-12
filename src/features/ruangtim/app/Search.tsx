/** @jsxImportSource react */
// Search (SPEC "Search"): the command palette finds the best few hits as you type (`search` in client.ts), and the
// results page (/app/cari) lists them all with filters by kind and room. Hits are only what the person may open (search.ts).
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { SEARCH_KIND_LABELS, type SearchHit, type SearchPage } from '../contract-search'
import type { SearchKind } from '../search-schema'
import { useMe } from './me'

const searchKey = (q: string, kind: string | null, room: string | null, limit: number) =>
  `/api/ruangtim/search?${new URLSearchParams({ q, limit: String(limit), ...(kind ? { kind } : {}), ...(room ? { room } : {}) })}`

/** A snippet with the matched words highlighted (marks from the server, never HTML). */
export function Snippet({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\u0002[^\u0003]*\u0003)/)
  return <span className={className}>{parts.map((part, index) => part.startsWith('\u0002')
    ? <mark key={index} className="rounded-sm bg-amber-200/70 px-0.5 text-foreground dark:bg-amber-500/30">{part.slice(1, -1)}</mark>
    : <span key={index}>{part}</span>)}</span>
}

function HitLine({ hit, compact = false }: { hit: SearchHit; compact?: boolean }) {
  const context = [hit.where, hit.roomName].filter(Boolean).join(' · ')
  return <span className="flex min-w-0 flex-col gap-0.5">
    <span className="flex min-w-0 items-center gap-2">
      <Badge variant="outline" className="shrink-0 font-normal">{SEARCH_KIND_LABELS[hit.kind]}</Badge>
      <span className="truncate text-sm font-medium">{hit.title}</span>
    </span>
    {context && <span className="truncate text-xs text-muted-foreground">{context}</span>}
    {hit.snippet && <Snippet text={hit.snippet} className={cn('text-sm text-muted-foreground', compact ? 'line-clamp-1' : 'line-clamp-2')} />}
  </span>
}

const KINDS = Object.keys(SEARCH_KIND_LABELS) as SearchKind[]

/** /app/cari: all hits, by kind and room. */
export default function SearchPage() {
  const { data: me } = useMe()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const kind = params.get('jenis')
  const room = params.get('ruang')
  const [text, setText] = useState(q)
  useEffect(() => setText(q), [q])
  const { data, isFetching } = useQuery<SearchPage>({ queryKey: [searchKey(q, kind, room, 50)], enabled: q.trim().length > 0 })
  const set = (key: string, value: string | null) => setParams(current => {
    const next = new URLSearchParams(current)
    if (value) next.set(key, value); else next.delete(key)
    return next
  })
  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Cari" description="Tugas, komentar, pesan, pengumuman, dokumen, jadwal, jawaban, dan berkas yang boleh kamu lihat." />
    <form onSubmit={event => { event.preventDefault(); set('q', text.trim() || null) }} className="flex gap-2">
      <Input type="search" value={text} onChange={event => setText(event.target.value)} placeholder="Kata yang dicari" aria-label="Kata yang dicari" autoFocus className="h-10" />
      <Button type="submit">Cari</Button>
    </form>
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Jenis">
        {[null, ...KINDS].map(value => <button key={value ?? 'all'} type="button" aria-pressed={kind === value} onClick={() => set('jenis', value)}
          className="h-8 rounded-full border px-3 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{value ? SEARCH_KIND_LABELS[value] : 'Semua'}</button>)}
      </div>
      {me && <Select value={room ?? 'all'} onValueChange={value => set('ruang', value === 'all' ? null : value)}>
        <SelectTrigger className="h-8 w-48" aria-label="Ruang"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Semua ruang</SelectItem>
          {me.rooms.filter(option => option.member || me.role === 'owner' || me.role === 'admin').map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name}</SelectItem>)}
        </SelectContent>
      </Select>}
    </div>
    {!q.trim() ? <p className="text-sm text-muted-foreground">Ketik kata yang dicari. Awal kata sudah cukup: “gran” menemukan “granit”.</p>
      : !data ? <div className="h-24" role="status" aria-label="Memuat" />
      : !data.hits.length ? <p className="rounded-lg border px-3 py-8 text-center text-sm text-muted-foreground">Tidak ada hasil untuk “{q}”{kind ? ` di ${SEARCH_KIND_LABELS[kind as SearchKind]}` : ''}.</p>
      : <div className="space-y-2">
        <ul className={cn('divide-y rounded-lg border', isFetching && 'opacity-70')}>{data.hits.map(hit => <li key={`${hit.kind}-${hit.id}`}>
          <Link to={hit.link} className="block px-3 py-3 hover:bg-accent/50"><HitLine hit={hit} /></Link>
        </li>)}</ul>
        {data.more && <p className="text-sm text-muted-foreground">Menampilkan 50 hasil teratas. Tambah kata atau pilih jenis untuk mempersempit.</p>}
      </div>}
  </div>
}
