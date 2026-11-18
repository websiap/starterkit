/** @jsxImportSource react */
// Search (SPEC "Search"): the top bar's box ("Cari apa saja…", `/` to focus) with the best few hits as you type, and
// the results page (/app/cari) with filters by kind and room. Hits are only what the person may open (search.ts).
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search as SearchIcon } from 'lucide-react'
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

/** Waits for typing to pause before searching. */
function useDebounced<T>(value: T, ms = 200) {
  const [current, setCurrent] = useState(value)
  useEffect(() => { const timer = setTimeout(() => setCurrent(value), ms); return () => clearTimeout(timer) }, [value, ms])
  return current
}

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

/** The top bar's search box. */
export function SearchBox() {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDebounced(text.trim())
  const { data } = useQuery<SearchPage>({ queryKey: [searchKey(q, null, null, 8)], enabled: open && q.length >= 2, staleTime: 10_000 })
  const hits = q.length >= 2 ? data?.hits ?? [] : []

  // `/` focuses the box from anywhere but a text field.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (event.key !== '/' || event.metaKey || event.ctrlKey || target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"][data-state="open"]')) return
      event.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => setActive(0), [q])

  function go(path: string) {
    setOpen(false)
    input.current?.blur()
    navigate(path)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const hit = active > 0 ? hits[active - 1] : undefined
    if (hit) go(hit.link)
    else if (text.trim()) go(`/app/cari?q=${encodeURIComponent(text.trim())}`)
  }

  return <form role="search" onSubmit={submit} className="relative ml-auto w-full max-w-xs md:ml-2 md:max-w-sm">
    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input ref={input} type="search" value={text} placeholder="Cari apa saja…  /" aria-label="Cari" className="h-9 pl-8" autoComplete="off"
      aria-expanded={open && hits.length > 0} aria-controls="search-box-results"
      onChange={event => { setText(event.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
      onBlur={() => setTimeout(() => setOpen(false), 150)}
      onKeyDown={event => {
        if (event.key === 'Escape') { setOpen(false); input.current?.blur() }
        else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(index + 1, hits.length)) }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(index - 1, 0)) }
      }} />
    {open && q.length >= 2 && <div id="search-box-results" className="absolute top-full right-0 left-0 z-30 mt-1 max-h-[70vh] overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg md:-right-24">
      {data && !hits.length && <p className="px-3 py-4 text-center text-sm text-muted-foreground">Tidak ada hasil untuk “{q}”.</p>}
      <ul>{hits.map((hit, index) => <li key={`${hit.kind}-${hit.id}`}>
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => go(hit.link)}
          className={cn('w-full rounded-md px-2 py-2 text-left hover:bg-accent', active === index + 1 && 'bg-accent')}><HitLine hit={hit} compact /></button>
      </li>)}</ul>
      {hits.length > 0 && <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => go(`/app/cari?q=${encodeURIComponent(q)}`)}
        className="w-full rounded-md px-2 py-2 text-left text-sm text-primary hover:bg-accent">Semua hasil untuk “{q}” →</button>}
    </div>}
  </form>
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
  return <div className="mx-auto max-w-3xl space-y-5">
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
