/** @jsxImportSource react */
import { useEffect, useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'
import { REGION_SEARCH_MIN, type RegionHit } from '@/features/shopkit/region-data'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'

const LEVELS = { 1: 'Provinsi', 2: 'Kab/Kota', 3: 'Kecamatan' } as const

/** Finds a province, regency, or kecamatan and hands it to `onPick`, then clears itself. */
export function RegionSearch({ onPick, exclude = [], placeholder = 'Cari provinsi, kota, atau kecamatan' }: { onPick: (hit: RegionHit) => void; exclude?: string[]; placeholder?: string }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const list = useId()
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const ready = term.replace(/\s/g, '').length >= REGION_SEARCH_MIN
  const { data = [], isFetching } = useQuery<RegionHit[]>({ queryKey: [`/api/admin/shopkit/regions/search?all=1&q=${encodeURIComponent(term)}`], enabled: ready })
  const hits = data.filter((hit) => !exclude.includes(hit.code))
  useEffect(() => setActive(0), [data])
  const pick = (hit: RegionHit) => { onPick(hit); setQ(''); setTerm('') }

  return <div className="relative">
    <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
    <Input role="combobox" aria-label="Tambah wilayah" aria-expanded={ready} aria-controls={list} aria-autocomplete="list" autoComplete="off" placeholder={placeholder} className="pl-8" value={q}
      onChange={(e) => setQ(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
        else if (e.key === 'Enter') { e.preventDefault(); if (hits[active]) pick(hits[active]) }
      }} />
    {isFetching && <Loader2 className="absolute right-2.5 top-2.5 size-4 animate-spin text-muted-foreground" />}
    {ready && <ul id={list} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
      {!isFetching && hits.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">Tidak ditemukan.</li>}
      {hits.map((hit, i) => <li key={hit.code} role="option" aria-selected={i === active}
        className={cn('flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5', i === active && 'bg-accent text-accent-foreground')}
        onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(hit) }}>
        <span>{hit.label}</span><span className="shrink-0 text-xs text-muted-foreground">{LEVELS[hit.level]}</span>
      </li>)}
    </ul>}
  </div>
}
